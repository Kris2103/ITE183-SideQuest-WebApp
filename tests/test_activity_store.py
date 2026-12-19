import unittest
from datetime import datetime
from types import SimpleNamespace
from zoneinfo import ZoneInfo
from unittest.mock import MagicMock, call, patch

from app.activity_store import (
    ActivityDatabaseError,
    ActivityConflictError,
    ActivityNotFoundError,
    ActivityValidationError,
    complete_activity,
    create_activity,
    delete_activity,
    get_activity,
    list_activities,
    undo_activity_completion,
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
        self.query.ilike.return_value = self.query
        self.query.gte.return_value = self.query
        self.query.lte.return_value = self.query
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

    def test_list_activities_applies_combined_filters(self):
        chain = SupabaseChain([])

        list_activities(
            chain.client,
            search="  chapter ",
            category="academics",
            status="in_progress",
            date_from="2026-12-01",
            date_to="2026-12-31",
        )

        chain.query.ilike.assert_called_once_with("title", "%chapter%")
        chain.query.eq.assert_any_call("category", "academics")
        chain.query.eq.assert_any_call("status", "in_progress")
        chain.query.gte.assert_called_once_with("scheduled_date", "2026-12-01")
        chain.query.lte.assert_called_once_with("scheduled_date", "2026-12-31")

    def test_list_activities_escapes_search_wildcards(self):
        chain = SupabaseChain([])

        list_activities(chain.client, search=r"100%_done")

        chain.query.ilike.assert_called_once_with("title", r"%100\%\_done%")

    def test_list_activities_rejects_invalid_filters(self):
        invalid_filters = (
            lambda: list_activities(MagicMock(), category="chores"),
            lambda: list_activities(MagicMock(), status="deleted"),
            lambda: list_activities(MagicMock(), date_from="2026-02-30"),
            lambda: list_activities(MagicMock(), date_to="12/31/2026"),
            lambda: list_activities(
                MagicMock(),
                date_from="2026-12-20",
                date_to="2026-12-19",
            ),
            lambda: list_activities(MagicMock(), search="x" * 101),
        )
        for invalid_filter in invalid_filters:
            with self.subTest(invalid_filter=invalid_filter):
                with self.assertRaises(ActivityValidationError):
                    invalid_filter()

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

    def test_edit_difficulty_preserves_hidden_optional_fields(self):
        for difficulty in ("easy", "medium", "hard"):
            saved = {
                "id": ACTIVITY_ID, "description": "Fiction", "scheduled_time": "09:15:00",
                "difficulty": difficulty, "status": "completed",
            }
            chain = SupabaseChain([saved])
            result = update_activity(ACTIVITY_ID, {"difficulty": difficulty}, chain.client)
            chain.query.update.assert_called_once_with({"difficulty": difficulty})
            self.assertEqual(result, saved)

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
        self.assertEqual(
            chain.query.eq.call_args_list,
            [call("id", ACTIVITY_ID), call("id", ACTIVITY_ID)],
        )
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

    def test_completion_metadata_and_completed_status_cannot_be_set_by_crud(self):
        for field, value in (
            ("completed_at", "2026-12-19T15:00:00+08:00"),
            ("previous_status", "scheduled"),
        ):
            with self.subTest(field=field):
                with self.assertRaises(ActivityValidationError):
                    update_activity(ACTIVITY_ID, {field: value}, MagicMock())
        with self.assertRaises(ActivityValidationError):
            update_activity(ACTIVITY_ID, {"status": "completed"}, MagicMock())

    def test_crud_cannot_change_completed_status_without_undo(self):
        chain = SupabaseChain(
            [
                {
                    "id": ACTIVITY_ID,
                    "status": "completed",
                    "previous_status": "scheduled",
                    "completed_at": "2026-12-19T15:00:00+08:00",
                }
            ]
        )

        with self.assertRaises(ActivityConflictError):
            update_activity(ACTIVITY_ID, {"status": "scheduled"}, chain.client)
        chain.query.update.assert_not_called()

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

    def test_completion_preserves_each_active_status_and_uses_profile_timezone(self):
        for status in ("scheduled", "in_progress"):
            with self.subTest(previous_status=status):
                active = {"id": ACTIVITY_ID, "status": status}
                completed = {
                    "id": ACTIVITY_ID,
                    "status": "completed",
                    "previous_status": status,
                    "completed_at": "2026-12-19T15:00:00+08:00",
                }
                chain = SupabaseChain([active])
                chain.query.execute.side_effect = [
                    response([active]),
                    response([completed]),
                ]

                with patch(
                    "app.activity_store.dates.get_profile_timezone",
                    return_value=ZoneInfo("Asia/Manila"),
                ) as get_timezone:
                    row = complete_activity(ACTIVITY_ID, chain.client)

                update_payload = chain.query.update.call_args.args[0]
                self.assertEqual(update_payload["status"], "completed")
                self.assertEqual(update_payload["previous_status"], status)
                self.assertEqual(
                    datetime.fromisoformat(update_payload["completed_at"]).utcoffset().total_seconds(),
                    8 * 60 * 60,
                )
                chain.query.eq.assert_any_call("status", status)
                get_timezone.assert_called_once_with(chain.client)
                self.assertEqual(row, completed)

    def test_completion_uses_manila_when_profile_request_times_out(self):
        active = {"id": ACTIVITY_ID, "status": "in_progress"}
        completed = {**active, "status": "completed", "previous_status": "in_progress"}
        chain = SupabaseChain([active])
        chain.query.execute.side_effect = [response([active]), response([completed])]
        with patch("app.dates.get_profile_timezone", side_effect=TimeoutError()):
            with self.assertLogs("app.dates", level="WARNING"):
                self.assertEqual(complete_activity(ACTIVITY_ID, chain.client), completed)
        payload = chain.query.update.call_args.args[0]
        self.assertTrue(payload["completed_at"].endswith("+08:00"))

    def test_undo_completion_restores_each_active_status_and_clears_metadata(self):
        for previous_status in ("scheduled", "in_progress"):
            with self.subTest(previous_status=previous_status):
                completed = {
                    "id": ACTIVITY_ID,
                    "status": "completed",
                    "previous_status": previous_status,
                    "completed_at": "2026-12-19T15:00:00+08:00",
                }
                restored = {
                    "id": ACTIVITY_ID,
                    "status": previous_status,
                    "previous_status": None,
                    "completed_at": None,
                }
                chain = SupabaseChain([completed])
                chain.query.execute.side_effect = [
                    response([completed]),
                    response([restored]),
                ]

                row = undo_activity_completion(ACTIVITY_ID, chain.client)

                chain.query.update.assert_called_once_with(
                    {
                        "status": previous_status,
                        "previous_status": None,
                        "completed_at": None,
                    }
                )
                chain.query.eq.assert_any_call("previous_status", previous_status)
                self.assertEqual(row, restored)

    def test_completion_and_undo_reject_invalid_ids(self):
        for operation in (complete_activity, undo_activity_completion):
            with self.subTest(operation=operation):
                with self.assertRaises(ActivityValidationError):
                    operation("not-a-uuid", MagicMock())

    def test_completion_and_undo_return_not_found(self):
        for operation in (complete_activity, undo_activity_completion):
            with self.subTest(operation=operation):
                with self.assertRaises(ActivityNotFoundError):
                    operation(ACTIVITY_ID, SupabaseChain([]).client)

    def test_completion_and_undo_wrap_database_errors(self):
        for operation in (complete_activity, undo_activity_completion):
            with self.subTest(operation=operation):
                chain = SupabaseChain([])
                chain.query.execute.side_effect = RuntimeError("database unavailable")
                with self.assertRaises(ActivityDatabaseError):
                    operation(ACTIVITY_ID, chain.client)

    def test_completion_is_idempotent_for_completed_activity(self):
        already_completed = {
            "id": ACTIVITY_ID,
            "status": "completed",
            "previous_status": "in_progress",
            "completed_at": "2026-12-19T15:00:00+08:00",
        }
        chain = SupabaseChain([already_completed])

        row = complete_activity(ACTIVITY_ID, chain.client)

        chain.query.update.assert_not_called()
        self.assertEqual(row, already_completed)

    def test_undo_is_idempotent_for_active_activity(self):
        active = {"id": ACTIVITY_ID, "status": "in_progress"}
        chain = SupabaseChain([active])

        row = undo_activity_completion(ACTIVITY_ID, chain.client)

        chain.query.update.assert_not_called()
        self.assertEqual(row, active)

    def test_completion_conflict_does_not_overwrite_newer_status(self):
        active = {"id": ACTIVITY_ID, "status": "scheduled"}
        changed = {"id": ACTIVITY_ID, "status": "in_progress"}
        chain = SupabaseChain([active])
        chain.query.execute.side_effect = [
            response([active]),
            response([]),
            response([changed]),
        ]

        with patch(
            "app.activity_store.dates.get_profile_timezone",
            return_value=ZoneInfo("Asia/Manila"),
        ):
            with self.assertRaises(ActivityConflictError):
                complete_activity(ACTIVITY_ID, chain.client)


if __name__ == "__main__":
    unittest.main()
