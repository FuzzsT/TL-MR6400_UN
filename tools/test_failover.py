"""Host-side contract for the lightweight failover decision helper."""
import pathlib
import subprocess
import unittest

HELPER = pathlib.Path("overlay/luci/usr/sbin/mr6400-failover-decision")

class FailoverDecision(unittest.TestCase):
    def decision(self, enabled, mode, failures, healthy):
        return subprocess.check_output(
            ["sh", str(HELPER), enabled, mode, str(failures), healthy],
            text=True).strip()

    def test_disabled_or_bridge_never_switches(self):
        self.assertEqual(self.decision("0", "wisp", 3, "0"), "idle")
        self.assertEqual(self.decision("1", "ap", 3, "0"), "idle")

    def test_transient_failure(self):
        self.assertEqual(self.decision("1", "wisp", 0, "0"), "wait 1")
        self.assertEqual(self.decision("1", "wisp", 1, "0"), "wait 2")

    def test_third_failure_requests_candidate(self):
        self.assertEqual(self.decision("1", "wisp", 2, "0"), "switch")

    def test_recovery_resets_counter(self):
        self.assertEqual(self.decision("1", "wisp", 2, "1"), "wait 0")

if __name__ == "__main__":
    unittest.main()
