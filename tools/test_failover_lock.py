import pathlib
import subprocess
import tempfile
import unittest

SCRIPT = pathlib.Path(__file__).resolve().parents[1] / "overlay/luci/usr/sbin/mr6400-failover-lock"

class LockTest(unittest.TestCase):
    def test_contention_and_cleanup(self):
        with tempfile.TemporaryDirectory() as tmp:
            lock = pathlib.Path(tmp) / "lock"
            lock.mkdir()
            result = subprocess.run(["sh", str(SCRIPT), str(lock), "true"])
            self.assertNotEqual(result.returncode, 0)
            self.assertTrue(lock.is_dir())
            lock.rmdir()
            result = subprocess.run(["sh", str(SCRIPT), str(lock), "false"])
            self.assertNotEqual(result.returncode, 0)
            self.assertFalse(lock.exists())
            result = subprocess.run(["sh", str(SCRIPT), str(lock), "true"])
            self.assertEqual(result.returncode, 0)
            self.assertFalse(lock.exists())

if __name__ == "__main__":
    unittest.main()
