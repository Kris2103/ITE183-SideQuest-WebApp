# Testing

The automated checks run locally and use fake Supabase responses or synthetic browser data. They do not connect to the shared Supabase project or need real user accounts.

## Python

Python tests cover Flask configuration and routes, sign-up and sign-in validation, sessions and CSRF, activity storage and routes, date and timezone handling, analytics, garden progress, profiles, and notifications. Supabase and database behavior is replaced with fakes where needed.

From the repository root, run:

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
```

## Browser JavaScript

JavaScript tests use Node's built-in test runner. Small DOM and API harnesses exercise activity requests and menus, completion and undo, garden and insight updates, plant collection, and notification synchronization. No browser or npm package installation is required.

From the repository root, run:

```powershell
node --test
```
