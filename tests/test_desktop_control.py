import tempfile
import types
import unittest
from pathlib import Path
from unittest.mock import patch

import desktop_gui
import desktop_system
import jarvis_actions


class DesktopSystemFileTests(unittest.TestCase):
    def test_file_lifecycle_and_confirmation_gate(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            f1 = root / "notlar.txt"
            res = desktop_system.create_item(str(f1), kind="file", content="Merhaba Dünya ğüşıöç")
            self.assertTrue(res["ok"] and res["verified"])

            listed = desktop_system.list_directory(str(root))
            self.assertTrue(listed["ok"])
            self.assertEqual(listed["count"], 1)

            found = desktop_system.search_files(str(root), "notlar")
            self.assertTrue(found["ok"] and len(found["matches"]) == 1)

            read_res = desktop_system.read_file_text(str(f1))
            self.assertTrue(read_res["ok"])
            self.assertIn("ğüşıöç", read_res["content"])

            edit_res = desktop_system.edit_file_text(str(f1), "\nEk satır", mode="append")
            self.assertTrue(edit_res["ok"])

            meta = desktop_system.get_metadata(str(f1))
            self.assertTrue(meta["ok"] and meta["sizeBytes"] > 0)

            copied = root / "kopya.txt"
            self.assertTrue(desktop_system.copy_item(str(f1), str(copied))["ok"])
            self.assertTrue(desktop_system.rename_item(str(copied), "yeni.txt")["ok"])

            sub = root / "arsiv"
            desktop_system.create_item(str(sub), kind="dir")
            self.assertTrue(desktop_system.move_item(str(root / "yeni.txt"), str(sub / "yeni.txt"))["ok"])

            # Silme işlemi onay olmadan gerçekleşmemeli
            gate = desktop_system.delete_item(str(f1), confirmed=False)
            self.assertFalse(gate["ok"])
            self.assertTrue(gate["requiresConfirmation"])
            self.assertTrue(f1.exists())

            # Onaylı silme
            deleted = desktop_system.delete_item(str(f1), confirmed=True)
            self.assertTrue(deleted["ok"] and deleted["verified"])
            self.assertFalse(f1.exists())

    def test_system_stats_and_shell_confirmation_gate(self):
        stats = desktop_system.get_system_stats()
        self.assertTrue(stats["ok"])
        self.assertIn("disks", stats)

        gate = desktop_system.run_shell_command("Write-Output 'ok'", confirmed=False)
        self.assertFalse(gate["ok"])
        self.assertTrue(gate["requiresConfirmation"])
        desktop_system.CONFIRMATIONS.cancel(gate["confirmationId"])

        kill_gate = desktop_system.kill_process("notepad.exe", confirmed=False)
        self.assertFalse(kill_gate["ok"])
        self.assertTrue(kill_gate["requiresConfirmation"])
        desktop_system.CONFIRMATIONS.cancel(kill_gate["confirmationId"])


class DesktopGuiAndUiaTests(unittest.TestCase):
    def test_media_seek_sets_and_verifies_slider(self):
        class _RangeValue:
            Minimum = 0.0
            Maximum = 300.0
            Value = 10.0

            def SetValue(self, v):
                self.Value = v

        rv = _RangeValue()
        slider = types.SimpleNamespace(
            ControlTypeName="SliderControl",
            IsOffscreen=False,
            BoundingRectangle=types.SimpleNamespace(width=lambda: 400),
            GetPattern=lambda _p: rv,
        )
        uia = types.SimpleNamespace(PatternId=types.SimpleNamespace(RangeValuePattern=10003))
        with (
            patch.object(desktop_gui, "_uia", uia),
            patch.object(desktop_gui, "_find_target_hwnd", return_value=(100, "Spotify", "spotify")),
            patch.object(desktop_gui, "_restore_and_focus"),
            patch.object(desktop_gui, "_uia_tree", return_value=[slider]),
            patch.object(desktop_gui, "_InputGuard", return_value=types.SimpleNamespace(start=lambda: None, close=lambda: None, check=lambda: None)),
            patch.object(desktop_gui, "_wait"),
        ):
            res = desktop_gui.media_seek(125.0, "Spotify")
        self.assertTrue(res["ok"] and res["verified"])
        self.assertEqual(res["position"], 125.0)

    def test_click_ui_element_verifies_screen_change(self):
        class _Invoke:
            def __init__(self):
                self.called = False

            def Invoke(self):
                self.called = True

        inv = _Invoke()
        btn = types.SimpleNamespace(
            Name="Oynat",
            AutomationId="PlayBtn",
            ControlTypeName="ButtonControl",
            IsOffscreen=False,
            IsEnabled=True,
            GetPattern=lambda _p: inv,
        )
        uia = types.SimpleNamespace(PatternId=types.SimpleNamespace(InvokePattern=10000))
        with (
            patch.object(desktop_gui, "_uia", uia),
            patch.object(desktop_gui, "_find_target_hwnd", return_value=(100, "Müzik", "music")),
            patch.object(desktop_gui, "_restore_and_focus"),
            patch.object(desktop_gui, "_uia_tree", return_value=[btn]),
            patch.object(desktop_gui, "capture_screen", side_effect=[{"hash": "aaa"}, {"hash": "bbb"}]),
            patch.object(desktop_gui, "_InputGuard", return_value=types.SimpleNamespace(start=lambda: None, close=lambda: None, check=lambda: None)),
            patch.object(desktop_gui, "_wait"),
        ):
            res = desktop_gui.click_ui_element("Oynat", "Müzik")
        self.assertTrue(res["ok"] and res["verified"] and res["screenChanged"])
        self.assertTrue(inv.called)

    def test_discord_call_button_ignores_voice_message_button(self):
        voice_msg_btn = types.SimpleNamespace(
            Name="Sesli mesaj gönder",
            ControlTypeName="ButtonControl",
            IsEnabled=True,
            IsOffscreen=False,
        )
        call_btn = types.SimpleNamespace(
            Name="Sesli Arama Başlat",
            ControlTypeName="ButtonControl",
            IsEnabled=True,
            IsOffscreen=False,
            GetPattern=lambda _p: types.SimpleNamespace(Invoke=lambda **_kw: True),
        )
        uia = types.SimpleNamespace(PatternId=types.SimpleNamespace(InvokePattern=10000))
        with (
            patch.object(desktop_gui, "_uia", uia),
            patch.object(desktop_gui, "_uia_tree", return_value=[voice_msg_btn, call_btn]),
            patch.object(desktop_gui, "_foreground", return_value=True),
        ):
            label = desktop_gui._call_button(123, types.SimpleNamespace(check=lambda: None), "voice", "discord", prepare_only=True)
        self.assertEqual(label, "Sesli Arama Başlat")


class ActionParserAndSafetyTests(unittest.TestCase):
    def setUp(self):
        desktop_system.DUPLICATE_GUARD.clear()

    def test_new_voice_commands_parse(self):
        self.assertEqual(jarvis_actions.parse_explicit_action("müzikte 2. dakikaya git"), {"kind": "media_seek", "seconds": "120"})
        self.assertEqual(jarvis_actions.parse_explicit_action("1 dakika 30 saniyeye sar"), {"kind": "media_seek", "seconds": "90"})
        self.assertEqual(jarvis_actions.parse_explicit_action("pencereyi sola yasla"), {"kind": "window_action", "op": "snap", "snap": "left", "target": ""})
        self.assertEqual(jarvis_actions.parse_explicit_action("Spotify penceresine geç"), {"kind": "window_action", "op": "focus", "target": "Spotify"})
        self.assertEqual(jarvis_actions.parse_explicit_action("sistem durumunu göster"), {"kind": "system_stats"})
        self.assertEqual(jarvis_actions.parse_explicit_action("ekranı incele"), {"kind": "inspect_ui", "window": ""})
        self.assertEqual(
            jarvis_actions.parse_explicit_action("spotifydan sansar salvonun bombalar hedef bulur şarkısını aç"),
            {"kind": "spotify_play", "query": "sansar salvonun bombalar hedef bulur"},
        )
        self.assertEqual(
            jarvis_actions.parse_explicit_action("discorddan lexy.dev'e mesaj yaz: merhaba"),
            {"kind": "discord_message", "target": "lexy.dev", "message": "merhaba"},
        )
        self.assertEqual(
            jarvis_actions.parse_explicit_action("youtube.com sitesini aç"),
            {"kind": "open_url", "url": "youtube.com"},
        )

    def test_irreversible_message_and_call_require_confirmation_and_clean_temp_vision(self):
        # _TempVisionSession geçici klasör oluşturup kapanışta tamamen silmeli
        vis = desktop_gui._TempVisionSession()
        temp_dir = vis._dir
        self.assertTrue(temp_dir.exists())
        vis.close()
        self.assertFalse(temp_dir.exists())

        # Discord mesajı: ilk aşamada onay istemeli, "onayla" deyince confirmed=True ile göndermeli
        with patch("jarvis_actions.execute_gui_action", return_value={"ok": False, "requiresConfirmation": True, "message": "Discord'da lexy.dev kullanıcısına mesaj kutusu hazır, göndereyim mi?"}) as gui:
            step1 = jarvis_actions.execute_explicit_action("Discord mesaj gönder to lexy.dev: selam")
        self.assertFalse(step1["ok"])
        self.assertTrue(step1["requiresConfirmation"])
        self.assertTrue(step1.get("confirmationId"))
        self.assertEqual(gui.call_count, 1)

        with patch("jarvis_actions.execute_gui_action", return_value={"ok": True, "verified": True, "message": "gönderildi"}) as gui2:
            step2 = jarvis_actions.execute_explicit_action("onayla")
        self.assertTrue(step2["ok"])
        gui2.assert_called_once()
        self.assertTrue(gui2.call_args[0][0]["confirmed"])

        # WhatsApp arama: "iptal" deyince tetiklenmeden iptal olmalı
        with patch("jarvis_actions.execute_gui_action", return_value={"ok": False, "requiresConfirmation": True, "message": "WhatsApp'ta Ali kişisini sesli aramak üzereyim, onaylıyor musun?"}):
            call_step = jarvis_actions.execute_explicit_action("WhatsApp'tan Ali'ye sesli ara")
        self.assertTrue(call_step["requiresConfirmation"])
        cancel_res = jarvis_actions.execute_explicit_action("hayır")
        self.assertTrue(cancel_res["ok"])
        self.assertFalse(desktop_system.CONFIRMATIONS.has_pending())

    def test_duplicate_command_is_blocked_and_confirmation_flow_works(self):
        with patch("jarvis_actions.execute_gui_action", return_value={"ok": True, "verified": True, "message": "ok"}) as gui:
            first = jarvis_actions.execute_explicit_action("pencereyi küçült")
            second = jarvis_actions.execute_explicit_action("pencereyi küçült")
        self.assertTrue(first["ok"])
        self.assertFalse(second["ok"])
        self.assertTrue(second.get("duplicateBlocked"))
        self.assertEqual(gui.call_count, 1)

        with tempfile.TemporaryDirectory() as tmp:
            victim = Path(tmp) / "silinecek.txt"
            victim.write_text("test", encoding="utf-8")
            pending = jarvis_actions.execute_structured_action("dosya_yonet", {"islem": "sil", "yol": str(victim)})
            self.assertFalse(pending["ok"])
            self.assertTrue(pending["requiresConfirmation"])
            self.assertTrue(victim.exists())

            confirmed = jarvis_actions.execute_explicit_action("onayla")
            self.assertTrue(confirmed["ok"])
            self.assertFalse(victim.exists())


if __name__ == "__main__":
    unittest.main()
