"""In-memory stand-in for the signed-in Supabase client used by #16 tests.

It supports only the query methods those modules call. Rows are limited to one
owner to mirror row-level security; the real policies are covered by the pgTAP
tests in supabase/tests.
"""

from copy import deepcopy
from datetime import datetime, timezone
from types import SimpleNamespace
from uuid import uuid4


class FakeDatabase:
    """Data shared by every user's client. Set fail to simulate an outage."""

    def __init__(self):
        self.tables = {"profiles": [], "activities": [], "notifications": []}
        self.objects = {}
        self.fail = set()

    def add_profile(self, user_id, display_name, **values):
        self.tables["profiles"].append(
            {"id": user_id, "display_name": display_name, "timezone": "Asia/Manila",
             "avatar_path": None, "appearance": "system", **values}
        )

    def add_activity(self, user_id, title, scheduled_date, **values):
        activity = {
            "id": str(uuid4()), "user_id": user_id, "title": title, "category": "academics",
            "scheduled_date": scheduled_date, "scheduled_time": None, "status": "scheduled",
            **values,
        }
        self.tables["activities"].append(activity)
        return activity

    def delete_activity(self, activity_id):
        for table, key in (("activities", "id"), ("notifications", "activity_id")):
            self.tables[table] = [r for r in self.tables[table] if r[key] != activity_id]


class FakeClient:
    def __init__(self, database, user_id):
        self.database = database
        self.user_id = user_id
        self.storage = SimpleNamespace(from_=lambda bucket: FakeBucket(database, user_id))

    def table(self, name):
        return FakeQuery(self, name)


class FakeQuery:
    def __init__(self, client, table):
        self.client, self.name = client, table
        self.filters, self.changes, self.new_rows = [], None, None
        self.sort, self.maximum = None, None

    def select(self, *_):
        return self

    def update(self, changes):
        self.changes = changes
        return self

    def upsert(self, rows, *, on_conflict, ignore_duplicates):
        assert ignore_duplicates
        self.new_rows, self.keys = rows, on_conflict.split(",")
        return self

    def _filter(self, test):
        self.filters.append(test)
        return self

    def eq(self, field, value):
        return self._filter(lambda row: row[field] == value)

    def in_(self, field, values):
        return self._filter(lambda row: row[field] in values)

    def gte(self, field, value):
        return self._filter(lambda row: row[field] is not None and row[field] >= value)

    def lte(self, field, value):
        return self._filter(lambda row: row[field] is not None and row[field] <= value)

    def is_(self, field, value):
        assert value == "null"
        return self._filter(lambda row: row[field] is None)

    def order(self, field, desc=False):
        self.sort = (field, desc)
        return self

    def limit(self, maximum):
        self.maximum = maximum
        return self

    def execute(self):
        database, user_id = self.client.database, self.client.user_id
        if self.name in database.fail or (self.name, "update") in database.fail and self.changes:
            raise ConnectionError("offline")
        table = database.tables[self.name]
        if self.new_rows is not None:
            existing = {tuple(row[key] for key in self.keys) for row in table}
            for row in self.new_rows:
                if tuple(row[key] for key in self.keys) not in existing:
                    table.append({"id": str(uuid4()), "user_id": user_id, "read_at": None,
                                  "created_at": datetime.now(timezone.utc).isoformat(), **row})
            return SimpleNamespace(data=[])
        owner = "id" if self.name == "profiles" else "user_id"
        rows = [r for r in table if r[owner] == user_id and all(f(r) for f in self.filters)]
        if self.changes:
            for row in rows:
                row.update(self.changes)
        if self.sort:
            rows.sort(key=lambda row: row[self.sort[0]], reverse=self.sort[1])
        return SimpleNamespace(data=deepcopy(rows[: self.maximum]))


class FakeBucket:
    def __init__(self, database, user_id):
        self.database, self.user_id = database, user_id

    def _check(self, path):
        if "storage" in self.database.fail:
            raise ConnectionError("offline")
        if not path.startswith(f"{self.user_id}/"):
            raise PermissionError("row-level security")

    def upload(self, path, content, options):
        self._check(path)
        self.database.objects[path] = (content, options["content-type"])

    def remove(self, paths):
        for path in paths:
            self._check(path)
            self.database.objects.pop(path, None)

    def create_signed_url(self, path, seconds):
        self._check(path)
        return {"signedURL": f"https://example.supabase.co/signed/{path}?expires={seconds}"}
