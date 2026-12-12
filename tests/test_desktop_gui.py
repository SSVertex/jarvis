import types
import unittest
from unittest.mock import patch

import desktop_gui


class _Guard:
    def check(self):
        return None


class _InvokePattern:
    def __init__(self, control):
        self.control = control

    def Invoke(self, **_kwargs):
        self.control.invoked = True
        return True


class _Button:
    ControlTypeName = "ButtonControl"
    IsEnabled = True
    IsOffscreen = False

    def __init__(self, name):
        self.Name = name
        self.invoked = False

    def GetPattern(self, _pattern):
        return _InvokePattern(self)


class DesktopGuardTests(unittest.TestCase):
    def test_mouse_sensor_jitter_does_not_cancel_automation(self):
        self.assertEqual(
            desktop_gui._mouse_cancel_reason(0x0200, 0, 102, 101, (100, 100)),
            "",
        )

    def test_real_mouse_movement_and_click_cancel_automation(self):
        self.assertTrue(
            desktop_gui._mouse_cancel_reason(0x0200, 0, 104, 100, (100, 100))
        )
        self.assertTrue(
            desktop_gui._mouse_cancel_reason(0x0201, 0, 100, 100, (100, 100))
        )

    def test_injected_mouse_events_are_ignored(self):
        self.assertEqual(
            desktop_gui._mouse_cancel_reason(0x0201, 0x01, 200, 200, (100, 100)),
            "",
        )


class DesktopCallTests(unittest.TestCase):
    def _run_call_button(self, label):
        button = _Button(label)
        active_call = types.SimpleNamespace(
            Name="End Call",
            ControlTypeName="ButtonControl",
            IsEnabled=True,
            IsOffscreen=False,
        )
        uia = types.SimpleNamespace(PatternId=types.SimpleNamespace(InvokePattern=1))
        with (
            patch.object(desktop_gui, "_uia", uia),
            patch.object(desktop_gui, "_uia_tree", side_effect=[[button], [active_call]]),
            patch.object(desktop_gui, "_foreground", return_value=True),
            patch.object(desktop_gui, "_wait"),
        ):
            result = desktop_gui._call_button(123, _Guard(), "video" if "video" in label.lower() else "voice", "discord")
        return button, result

    def test_voice_and_video_call_controls_are_distinguished(self):
        voice, voice_result = self._run_call_button("Start Voice Call")
        video, video_result = self._run_call_button("Start Video Call")
        self.assertTrue(voice.invoked)
        self.assertTrue(video.invoked)
        self.assertIn("voice", voice_result)
        self.assertIn("video", video_result)

    def test_ambiguous_call_buttons_fail_without_invoking_either(self):
        first, second = _Button("Start Voice Call"), _Button("Voice Call")
        uia = types.SimpleNamespace(PatternId=types.SimpleNamespace(InvokePattern=1))
        with (
            patch.object(desktop_gui, "_uia", uia),
            patch.object(desktop_gui, "_uia_tree", return_value=[first, second]),
            patch.object(desktop_gui, "_foreground", return_value=True),
        ):
            with self.assertRaisesRegex(RuntimeError, "tek bir voice arama"):
                desktop_gui._call_button(123, _Guard(), "voice", "discord")
        self.assertFalse(first.invoked)
        self.assertFalse(second.invoked)


if __name__ == "__main__":
    unittest.main()
