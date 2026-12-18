import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock

from app.activity_store import (
    ActivityDatabaseError,
    ActivityNotFoundError,
    ActivityValidationError,
    create_activity,
    delete_activity,
    get_activity,
    list_activities,
    update_activity,
)


ACTIVITY_ID = "11111111-1111-4111-8111-111111111111"


def response(data):
    return SimpleNamespace(data=data)


class SupabaseChain:
    def __init__(self, data):
        self.client = MagicMock()
        self.table = MagicMock()
        self.query = MagicMock()
        self.table.return_value = self.query
        self.query.select.return_value = self.query
        self.query.order.return_value = self.query
        self.query.limit.return_value = self.query
        self.query.eq.return_value = self.query
        self.query.insert.return_value = self.query
        self.query.update.return_value = self.query
        self.query.delete.return_value = self.query
        self.query.execute.return_value = response(data)
        self.client.table.return_value = self.query


class ActivityStoreTests(unittest.TestCase):
    def valid_payload(self):
        return {
            "title": "Review chapter",
            "category": "academics",
            "description": "Read and summarize the chapter.",
            "scheduled_date": "2026-12-18",
            "scheduled_time": "18:30",
            "difficulty": "medium",
            "notes": "Bring the study guide.",
            "status": "scheduled",
        }

    def test_list_activities_orders_visible_rows(self):
        chain = SupabaseChain([{"id": ACTIVITY_ID}])

        rows = list_activities(chain.client)

        chain.client.table.assert_called_once_with("activities")
        chain.query.select.assert_called_once_with("*")
        chain.query.order.assert_any_call("scheduled_date", desc=False)
        chain.query.order.assert_any_call("scheduled_time", desc=False)
        self.assertEqual(rows, [{"id": ACTIVITY_ID}])

    def test_list_activities_rejects_invalid_response_data(self):
        chain = SupabaseChain(None)

        with self.assertRaises(ActivityDatabaseError):
            list_activities(chain.client)

    def test_get_activity_returns_owned_activity(self):
        chain = SupabaseChain([{"id": ACTIVITY_ID, "title": "Review"}])

        row = get_activity(ACTIVITY_ID, chain.client)

        chain.query.eq.assert_called_once_with("id", ACTIVITY_ID)
        self.assertEqual(row["title"], "Review")

    def test_get_activity_returns_not_found(self):
        chain = SupabaseChain([])

        with self.assertRaises(ActivityNotFoundError):
            get_activity(ACTIVITY_ID, chain.client)

    def test_create_activity_normalizes_fields_and_omits_ownership(self):
        chain = SupabaseChain([{"id": ACTIVITY_ID, **self.valid_payload()}])

        row = create_activity(self.valid_payload(), chain.client)

        inserted = chain.query.insert.call_args.args[0]
        self.assertNotIn("user_id", inserted)
        self.assertNotIn("id", inserted)
        self.assertEqual(inserted["scheduled_time"], "18:30:00")
        self.assertEqual(row["id"], ACTIVITY_ID)

    def test_create_activity_defaults_optional_fields(self):
        chain = SupabaseChain([{"id": ACTIVITY_ID, "title": "Review"}])

        create_activity(
            {
                "title": "Review",
                "category": "academics",
                "scheduled_date": "2026-12-18",
            },
            chain.client,
        )

        inserted = chain.query.insert.call_args.args[0]
        self.assertEqual(inserted["difficulty"], "medium")
        self.assertEqual(inserted["status"], "scheduled")
        self.assertEqual(inserted["description"], "")
        self.assertEqual(inserted["notes"], "")
        self.assertNotIn("scheduled_time", inserted)

    def test_update_activity_supports_partial_update(self):
        chain = SupabaseChain([{"id": ACTIVITY_ID, "title": "Changed"}])

        row = update_activity(
            ACTIVITY_ID,
            {"title": "Changed", "status": "in_progress"},
            chain.client,
        )

        chain.query.update.assert_called_once_with(
            {"title": "Changed", "status": "in_progress"}
        )
        chain.query.eq.assert_called_once_with("id", ACTIVITY_ID)
        self.assertEqual(row["title"], "Changed")

    def test_update_activity_replace_requires_full_editable_payload(self):
        chain = SupabaseChain([{"id": ACTIVITY_ID, "title": "Replaced"}])
        full_payload = {
            "title": "Replaced",
            "category": "sidequests",
            "scheduled_date": "2026-12-20",
            "difficulty": "hard",
            "status": "in_progress",
        }

        update_activity(
            ACTIVITY_ID,
            full_payload,
            chain.client,
            replace=True,
        )

        chain.query.update.assert_called_once_with(
            {
                **full_payload,
                "description": "",
                "notes": "",
                "scheduled_time": None,
            }
        )

    def test_update_activity_replace_rejects_missing_required_fields(self):
        chain = SupabaseChain([{"id": ACTIVITY_ID}])

        with self.assertRaises(ActivityValidationError):
            update_activity(
                ACTIVITY_ID,
                {"title": "Replaced"},
                chain.client,
                replace=True,
            )

    def test_update_activity_returns_not_found(self):
        chain = SupabaseChain([])

        with self.assertRaises(ActivityNotFoundError):
            update_activity(ACTIVITY_ID, {"title": "Changed"}, chain.client)

    def test_delete_activity_returns_deleted_row(self):
        chain = SupabaseChain([{"id": ACTIVITY_ID}])

        row = delete_activity(ACTIVITY_ID, chain.client)

        chain.query.eq.assert_called_once_with("id", ACTIVITY_ID)
        self.assertEqual(row["id"], ACTIVITY_ID)

    def test_delete_activity_returns_not_found(self):
        chain = SupabaseChain([])

        with self.assertRaises(ActivityNotFoundError):
            delete_activity(ACTIVITY_ID, chain.client)

    def test_invalid_activity_id_is_rejected(self):
        for activity_id in ("", "not-a-uuid", None):
            with self.subTest(activity_id=activity_id):
                with self.assertRaises(ActivityValidationError):
                    get_activity(activity_id, MagicMock())

    def test_invalid_fields_are_rejected(self):
        invalid_payloads = (
            {"title": "", "category": "academics", "scheduled_date": "2026-12-18"},
            {"title": "Review", "category": "chores", "scheduled_date": "2026-12-18"},
            {"title": "Review", "category": "academics", "scheduled_date": "2026-02-30"},
            {"title": "Review", "category": "academics", "scheduled_date": "2026-12-18", "difficulty": "hardest"},
            {"title": "Review", "category": "academics", "scheduled_date": "2026-12-18", "status": "completed"},
            {"title": "Review", "category": "academics", "scheduled_date": "2026-12-18", "scheduled_time": "25:00"},
        )
        for payload in invalid_payloads:
            with self.subTest(payload=payload):
                with self.assertRaises(ActivityValidationError):
                    create_activity(payload, MagicMock())

    def test_unknown_and_ownership_fields_are_rejected(self):
        for field, value in (
            ("user_id", "22222222-2222-4222-8222-222222222222"),
            ("id", ACTIVITY_ID),
            ("completed_at", "2026-12-18T10:00:00Z"),
            ("previous_status", "scheduled"),
            ("created_at", "2026-12-18T10:00:00Z"),
            ("unknown_field", "value"),
        ):
            with self.subTest(field=field):
                with self.assertRaises(ActivityValidationError):
                    create_activity(
                        {
                            "title": "Review",
                            "category": "academics",
                            "scheduled_date": "2026-12-18",
                            field: value,
                        },
                        MagicMock(),
                    )

    def test_update_rejects_empty_payload(self):
        with self.assertRaises(ActivityValidationError):
            update_activity(ACTIVITY_ID, {}, MagicMock())

    def test_database_errors_are_consistent(self):
        chain = SupabaseChain([])
        chain.query.execute.side_effect = RuntimeError("database unavailable")

        operations = (
            lambda: list_activities(chain.client),
            lambda: get_activity(ACTIVITY_ID, chain.client),
            lambda: create_activity(self.valid_payload(), chain.client),
            lambda: update_activity(ACTIVITY_ID, {"title": "Changed"}, chain.client),
            lambda: delete_activity(ACTIVITY_ID, chain.client),
        )
        for operation in operations:
            with self.subTest(operation=operation):
                with self.assertRaises(ActivityDatabaseError):
                    operation()


if __name__ == "__main__":
    unittest.main()
