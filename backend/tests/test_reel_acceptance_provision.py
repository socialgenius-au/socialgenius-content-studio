"""Safety tests for provisioning guard; no database connection or account creation."""
import unittest
from scripts.provision_reel_acceptance_user import verify_scope, ACCEPTANCE_ENVIRONMENT_ID, ACCEPTANCE_PROJECT_ID, ACCEPTANCE_SERVICE_ID

class ProvisionGuard(unittest.TestCase):
    def test_only_explicit_acceptance_scope(self):
        env = {"RAILWAY_PROJECT_ID": ACCEPTANCE_PROJECT_ID, "RAILWAY_ENVIRONMENT_ID": ACCEPTANCE_ENVIRONMENT_ID, "RAILWAY_SERVICE_ID": ACCEPTANCE_SERVICE_ID}
        for username in ("sg_reel_acceptance_primary", "sg_reel_acceptance_isolation"):
            verify_scope(username, env)
        for invalid in ({}, {**env,"RAILWAY_ENVIRONMENT_ID":"production"}, {**env,"RAILWAY_PROJECT_ID":"other"}, {**env,"RAILWAY_SERVICE_ID":"other"}):
            with self.assertRaises(ValueError): verify_scope("sg_reel_acceptance_primary", invalid)
        for username in ("admin", "ayub", "sg_reel_acceptance_", "sg_reel_acceptance_../bad"):
            with self.assertRaises(ValueError): verify_scope(username, env)
