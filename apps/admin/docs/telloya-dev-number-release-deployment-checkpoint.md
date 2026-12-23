# DEV test-number release — deployment checkpoint

23 December 2026. PR #629 introduced the audited DEV-only number-release command. The reviewed schema migration `20261222210000` has been applied to the DEV database. `ADMIN_COMMERCIAL_RELEASE_TEST_NUMBER_ENABLED=true` is configured for the admin project's Preview environment on the `develop` branch only. A fresh admin build is required for the deployment to pick up the new environment variable; identical-source rebuilds were skipped by the existing ignored-build rule.

This documentation-only change triggers the normal develop admin build. It does not change the application, database, provider routing, production configuration, or deployment settings. Use the authenticated admin release command, not a direct database mutation. Confirm the number is non-live and unassigned at the provider before release; preserve all historical records. The next test step is controlled DEV reallocation and verification, not live activation.
