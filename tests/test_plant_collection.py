import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from app import plant_collection
from tests.test_auth import AuthTestCase


PLANT = {
    "id": "11111111-1111-4111-8111-111111111111",
    "month": "2026-11-01",
    "plant_key": "monthly_bloom",
    "target": 15,
    "completed_count": 16,
    "earned_at": "2026-11-18T12:30:00+08:00",
}


class PlantCollectionServiceTests(unittest.TestCase):
    def test_list_plants_reads_earned_records_in_reverse_month_order(self):
        query = MagicMock()
        query.select.return_value = query
        query.order.return_value = query
        query.execute.return_value = SimpleNamespace(data=[PLANT])
        client = MagicMock()
        client.table.return_value = query

        plants = plant_collection.list_plants(client)

        self.assertEqual(plants, [PLANT])
        client.table.assert_called_once_with("plant_collection")
        query.select.assert_called_once_with(
            "id, month, plant_key, target, completed_count, earned_at"
        )
        query.order.assert_called_once_with("month", desc=True)

    def test_unknown_plant_identifiers_are_reported_as_invalid_records(self):
        with self.assertRaises(plant_collection.PlantCollectionError):
            plant_collection._serialize_plant({**PLANT, "plant_key": "unmapped"})


class PlantCollectionRouteTests(AuthTestCase):
    @patch("app.plant_collection.list_plants", return_value=[PLANT])
    def test_collection_api_maps_saved_plant_details(self, list_plants):
        self.sign_in()

        response = self.client.get("/api/plant-collection")

        self.assertEqual(response.status_code, 200)
        plant = response.get_json()["plants"][0]
        self.assertEqual(plant["id"], PLANT["id"])
        self.assertEqual(plant["name"], "Monthly Bloom")
        self.assertEqual(plant["month_label"], "November 2026")
        self.assertEqual(plant["target"], 15)
        self.assertEqual(plant["completed_count"], 16)
        self.assertEqual(plant["earned_at"], PLANT["earned_at"])
        self.assertEqual(plant["image_url"], "/static/images/growing-plant.svg")
        list_plants.assert_called_once_with()

    def test_collection_api_requires_authentication(self):
        response = self.client.get("/api/plant-collection")

        self.assertEqual(response.status_code, 302)
        self.assertIn("/login?next=/api/plant-collection", response.headers["Location"])

    def test_garden_collection_has_loading_empty_and_error_states(self):
        self.sign_in()

        response = self.client.get("/adventure")
        page = response.get_data(as_text=True)

        self.assertEqual(response.status_code, 200)
        self.assertIn('data-plant-status role="status"', page)
        self.assertIn('data-plant-empty hidden', page)
        self.assertIn('data-plant-error role="alert" hidden', page)
        self.assertIn("plant-collection.js", page)
        self.assertNotIn('data-plant-month="October', page)
        self.assertNotIn('data-plant-card=', page)


if __name__ == "__main__":
    unittest.main()
