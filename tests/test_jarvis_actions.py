import json
import os
import unittest
from unittest.mock import patch

from jarvis import parse_env_file
from jarvis_actions import _phone_for, execute_explicit_action, parse_explicit_action


class ExplicitActionTests(unittest.TestCase):
    def test_recognizes_direct_commands(self):
        cases = [
            ("Jarvis, Spotify'da Bohemian Rhapsody çal", "spotify_play"),
            ("Spotify'da Bohemian Rhapsody aç", "spotify_play"),
            ("Spotify'dan Bohemian Rhapsody çal", "spotify_play"),
            ("Spotify'da ara: Tarkan Kuzu Kuzu", "spotify_play"),
            ("Tarkan Spotify'da çal", "spotify_play"),
            ("Spotify'da Bohemian Rhapsody şarkısını çal", "spotify_play"),
            ("Tarkan'ın Kuzu Kuzu şarkısını Spotify'da aç", "spotify_play"),
            ("play bad guy on spotify", "spotify_play"),
            ("WhatsApp mesaj gönder to Alice: merhaba", "whatsapp_message"),
            ("WhatsApp'tan Ahmet'e görüntülü ara", "whatsapp_call"),
            ("WhatsApp'tan Ahmet'e sesli ara", "whatsapp_call"),
            ("Discord mesaj gönder to kanal: merhaba", "discord_message"),
            ("Discord'da sesli ara: 1234567890", "discord_call"),
            ("Discord'da Ahmet'i görüntülü ara", "discord_call"),
            ("Ahmet'i Discord'da sesli ara", "discord_call"),
            ("Google'da ara PyInstaller", "google_search"),
            ("open notepad", "open_app"),
            (r"uygulama aç: C:\Windows\System32\notepad.exe", "open_app"),
        ]
        for command, expected_kind in cases:
            with self.subTest(command=command):
                parsed = parse_explicit_action(command)
                self.assertIsNotNone(parsed)
                self.assertEqual(parsed["kind"], expected_kind)

    def test_call_parser_keeps_platform_and_video_mode(self):
        cases = [
            ("WhatsApp'tan Ahmet'e görüntülü ara", "whatsapp_call", "Ahmet", "video"),
            ("WhatsApp sesli ara: Ayşe", "whatsapp_call", "Ayşe", "voice"),
            ("WhatsAppdan Ahmet'e sesli ara", "whatsapp_call", "Ahmet", "voice"),
            ("Discord'da Ahmet'i görüntülü ara", "discord_call", "Ahmet", "video"),
            ("Ahmet'i Discord'da sesli ara", "discord_call", "Ahmet", "voice"),
            ("Discord görüntülü ara: Ayşe", "discord_call", "Ayşe", "video"),
        ]
        for command, kind, target, mode in cases:
            with self.subTest(command=command):
                self.assertEqual(
                    parse_explicit_action(command),
                    {"kind": kind, "target": target, "mode": mode},
                )

    def test_spotify_commands_extract_only_the_requested_track(self):
        cases = [
            ("Spotify'da ara: Tarkan Kuzu Kuzu", "Tarkan Kuzu Kuzu"),
            ("Tarkan Spotify'da çal", "Tarkan"),
            ("Spotify'da Bohemian Rhapsody şarkısını çal", "Bohemian Rhapsody"),
            ("Tarkan'ın Kuzu Kuzu şarkısını Spotify'da aç", "Tarkan'ın Kuzu Kuzu"),
        ]
        for command, query in cases:
            with self.subTest(command=command):
                self.assertEqual(
                    parse_explicit_action(command),
                    {"kind": "spotify_play", "query": query},
                )

    def test_does_not_interpret_ordinary_or_model_like_text_as_actions(self):
        cases = [
            "Play some music, please.",
            "Maybe we should open Spotify later.",
            "Search for this in Google when you have time.",
            "Send a message to Alice saying hello.",
            "Use Discord to talk to my friends.",
            "open a random executable",
            "play C:\\Windows\\System32\\calc.exe",
        ]
        for command in cases:
            with self.subTest(command=command):
                self.assertIsNone(parse_explicit_action(command))

    def test_whatsapp_message_parsing_preserves_turkish_text(self):
        cases = [
            ("WhatsApp'tan Ahmet'e mesaj gönder: selam", "Ahmet", "selam"),
            ("WhatsApp'tan Ahmet'e mesaj gönder merhaba", "Ahmet", "merhaba"),
            ("WhatsApp'tan Ahmet'e mesaj yaz: nasılsın", "Ahmet", "nasılsın"),
            ("WhatsApp'tan Ahmet'e yolla görüşürüz", "Ahmet", "görüşürüz"),
        ]
        for command, target, message in cases:
            with self.subTest(command=command):
                self.assertEqual(
                    parse_explicit_action(command),
                    {"kind": "whatsapp_message", "target": target, "message": message},
                )

    def test_contact_map_is_local_exact_and_ambiguity_fails_closed(self):
        contacts = json.dumps({"Çağrı Özışık": "+90 (555) 111-2233"}, ensure_ascii=False)
        self.assertEqual(_phone_for("Cagri Ozisik", {"WHATSAPP_CONTACTS": contacts}), "905551112233")

        ambiguous = json.dumps(
            {"Şahin": "+90 555 111 2233", "Sahin": "+90 555 444 5566"},
            ensure_ascii=False,
        )
        self.assertEqual(_phone_for("Sahin", {"WHATSAPP_CONTACTS": ambiguous}), "")

    def test_whatsapp_alias_is_only_passed_to_visible_gui_search(self):
        contacts = json.dumps({"Çağrı Özışık": "+90 555 111 2233"}, ensure_ascii=False)
        with patch.dict(os.environ, {"WHATSAPP_CONTACTS": contacts}), patch(
            "jarvis_actions.execute_gui_action",
            return_value={"ok": True, "message": "sent"},
        ) as gui:
            result = execute_explicit_action("WhatsApp'tan Çağrı Özışık'a mesaj gönder: merhaba")

        self.assertTrue(result["handled"])
        gui.assert_called_once_with({
            "kind": "whatsapp_message",
            "target": "Çağrı Özışık",
            "message": "merhaba",
            "search_target": "905551112233",
        })

    def test_discord_action_delegates_to_gui_without_reading_or_using_tokens(self):
        with patch("jarvis_actions.execute_gui_action", return_value={"ok": False, "message": "UI unavailable"}) as gui:
            result = execute_explicit_action("Discord mesaj gönder to kanal: merhaba")

        self.assertEqual(result, {
            "handled": True,
            "kind": "discord_message",
            "ok": False,
            "message": "UI unavailable",
        })
        gui.assert_called_once_with({
            "kind": "discord_message",
            "target": "kanal",
            "message": "merhaba",
        })

    def test_non_explicit_command_never_calls_gui(self):
        with patch("jarvis_actions.execute_gui_action") as gui:
            result = execute_explicit_action("Lütfen Discord'da arkadaşlarımdan bahset.")
        self.assertEqual(result, {"handled": False})
        gui.assert_not_called()


class EnvParsingTests(unittest.TestCase):
    def test_supports_quotes_comments_and_empty_lines_safely(self):
        values = parse_env_file_from_text(
            '\n=ignored\n export NAME="Jarvis \\"Prime\\""\n'
            'ABOUT="line one\\nline two"\nTOKEN=abc # comment\n'
            "SINGLE='literal value'\n"
        )
        self.assertEqual(values, {
            "NAME": 'Jarvis "Prime"',
            "ABOUT": "line one\nline two",
            "TOKEN": "abc",
            "SINGLE": "literal value",
        })


def parse_env_file_from_text(text):
    from pathlib import Path
    from tempfile import TemporaryDirectory

    with TemporaryDirectory() as directory:
        path = Path(directory) / ".env"
        path.write_text(text, encoding="utf-8")
        return parse_env_file(path)


if __name__ == "__main__":
    unittest.main()
