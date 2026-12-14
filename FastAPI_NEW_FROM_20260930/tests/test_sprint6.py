"""
Database-free regression checks for Sprint 6:
- page order (Pulp, Papermaking, MR deliveries, Converting, Finished goods deliveries, Quality)
- Format "query" = dropdown
- DataType inferred from the column name when empty
- isSCcparameter header spelling
- master_config_reports: title / number / info / isSCconnected (reports not affected by SYNC)
- SYNC: global parameters combined with OR, then AND the supply chain filter
- date ranges: FROM AND TO of the same column = one condition (bug B3); all filters combined with AND
- linked parameters Converting <-> Finished goods deliveries (Batch ID, SSCC, Material ID)

Run from the application directory:
    PYTHONPATH=. python -m unittest tests.test_sprint5 tests.test_sprint6 -v
"""

import os
import subprocess
import sys
import unittest

from params import (
    APP_VERSION,
    PARAMETERS,
    GlobalParams,
    MultiValue,
    ReportCatalog,
    _infer_datatype,
    build_parameter_definitions,
    build_query,
    build_sc_query,
)


def multi(*items):
    return MultiValue(values=list(items))


def row(fid, page, section, table, column, master, pid=None, pid_max=None, link=None,
        sc=None, show=1, datatype="string", sc_header="isSCparameter"):
    r = {
        "FieldID": fid, "Page": page, "Section": section, "Table": table, "Column": column,
        "Name": column, "DataType": datatype, "ParameterID": pid, "ParameterIDmax": pid_max,
        "Mandatory": 0, "Show": show, "isMasterTable": master, "MasterTableColumn": link,
    }
    if sc is not None:
        r[sc_header] = sc
    return r


# master_config_global_param rows (subset of master_config2.xlsx)
GLOBAL_PARAMS = [
    {"Page": "Quality", "Section": "Notifications", "ID": "q-p1", "Name": "Notification Number", "Format": "free-text"},
    {"Page": "Quality", "Section": "Notifications", "ID": "q-p10", "Name": "DefectType", "Format": "query",
     "Query": "dim_notifdefecttype", "QueryColumn": "HarmonizedDefectTypeCodeText"},
    {"Page": "Pulp ", "Section": "Pulp production", "ID": "u-p1", "Name": "PlantId", "Format": "query",
     "Query": "dim_PULP_production_line", "QueryColumn": "PlantId"},
    {"Page": "Pulp", "Section": "Pulp production", "ID": "u-p2", "Name": "Pulp production line", "Format": "query",
     "Query": "dim_PULP_production_line", "QueryColumn": "PulpProductionLine"},
    {"Page": "Pulp", "Section": "Pulp production", "ID": "u-p4", "Name": "Production Date FROM", "Format": "calendar"},
    {"Page": "Pulp", "Section": "Pulp production", "ID": "u-p5", "Name": "Production Date TO", "Format": "calendar"},
    {"Page": "Pulp", "Section": "Pulp production", "ID": "u-p6", "Name": "Order Number", "Format": "free-text"},
    {"Page": "FinishedDeliveries", "Section": "Deliveries", "ID": "fd-p11", "Name": "DeliveryNumber", "Format": "free-text"},
    {"Page": "Mrdeliveries", "Section": "MR deliveries", "ID": "md-p2", "Name": "Material Id", "Format": "free-text"},
    {"Page": "Converting", "Section": "Finished good production", "ID": "cv-p3", "Name": "Produced Material Id", "Format": "free-text"},
    {"Page": "Converting", "Section": "Finished good production", "ID": "cv-p5", "Name": "Produced Batch ID", "Format": "free-text"},
    {"Page": "Converting", "Section": "Finished good production", "ID": "cv-p6", "Name": "Produced SSCC", "Format": "free-text"},
    {"Page": "Papermaking", "Section": "PM production", "ID": "pm-p4", "Name": "PM Order Number", "Format": "free-text"},
]


def definitions():
    return build_parameter_definitions(GLOBAL_PARAMS)


def catalog_rows():
    return [
        # Pulp: u3 master (no SYNC per master_config_reports), u2 slave of u3
        row("u-c1", "Pulp ", "u3", "v_Pulp_ProdOrders_details", "PlantId", 1, "u-p1", datatype=None),
        row("u-c5", "Pulp ", "u3", "v_Pulp_ProdOrders_details", "OrderNumber", 1, "u-p6", datatype=None),
        row("u-c9", "Pulp ", "u3", "v_Pulp_ProdOrders_details", "ProdDate", 1, "u-p4", "u-p5", datatype=None),
        row("u-c8", "Pulp ", "u3", "v_Pulp_ProdOrders_details", "sk_pk_tu", 1, show=0, datatype=None),
        row("u-c20", "Pulp ", "u2", "v_Pulp_ProdOrders", "OrderNumber", 0, link="u-c5", datatype=None),
        # Papermaking: p3 master (SYNC), header spelled isSCcparameter as in master_config2.xlsx
        row("pm-c1", "Papermaking", "p3", "v_PM_ProdOrders_details", "OrderNumber", 1, "pm-p4",
            sc=0, sc_header="isSCcparameter"),
        row("pm-c2", "Papermaking", "p3", "v_PM_ProdOrders_details", "BatchId", 1, "pm-p5",
            sc=1, sc_header="isSCcparameter"),
        row("pm-c3", "Papermaking", "p3", "v_PM_ProdOrders_details", "PlantId", 1, "pm-p1",
            sc=0, sc_header="isSCcparameter"),
        # Finished goods deliveries: fd2 master using the Finished goods deliveries alias IDs
        row("fd-c1", "FinishedDeliveries", "fd2", "v_zfin_hu_cust", "BatchId", 1, "fd-p6"),
        row("fd-c2", "FinishedDeliveries", "fd2", "v_zfin_hu_cust", "SSCC", 1, "fd-p7"),
        row("fd-c3", "FinishedDeliveries", "fd2", "v_zfin_hu_cust", "MaterialId", 1, "fd-p10"),
        row("fd-c4", "FinishedDeliveries", "fd2", "v_zfin_hu_cust", "sk_pk_tu", 1, show=0),
        # Quality: q1 master (not SYNC)
        row("q-c1", "Quality", "q1", "v_prod_complaints", "NotificationNumber", 1, "q-p1"),
        row("q-c2", "Quality", "q1", "v_prod_complaints", "sk_pk_tu", 1, show=0),
    ]


REPORT_SETTINGS = [
    {"Page": "Pulp ", "Section": "u-2", "Title": "Pulp production orders", "Table": "v_Pulp_ProdOrders",
     "isMasterTable": None, "isSCconnected": None, "info": "Summary of pulp production orders"},
    {"Page": "Pulp ", "Section": "u-3", "Title": "Pulp batches", "Table": "v_Pulp_ProdOrders_details",
     "isMasterTable": 1, "isSCconnected": None, "info": "Details about pulp batches"},
    {"Page": "Papermaking", "Section": "pm-3", "Title": "Paper machine mother reels",
     "Table": "v_PM_ProdOrders_details", "isMasterTable": 1, "isSCconnected": 1, "info": ""},
    {"Page": "FinishedDeliveries", "Section": "fd-2", "Title": "Finished goods handling units",
     "Table": "v_zfin_hu_cust", "isMasterTable": 1, "isSCconnected": 1},
    {"Page": "Quality", "Section": "q-1", "Title": "Product complaints", "Table": "v_prod_complaints",
     "isMasterTable": 1, "isSCconnected": None},
]


def catalog(settings=REPORT_SETTINGS):
    definitions()   # registers the dynamic parameters (u-p4 ...) and the linked aliases, as main.py does
    cat = ReportCatalog(catalog_rows())
    if settings is not None:
        cat.apply_report_settings(settings)
    return cat


class VersionAndOrderTests(unittest.TestCase):
    def test_version(self):
        self.assertEqual(APP_VERSION, "Sprint 6.0.0")

    def test_profiles_in_page_order(self):
        self.assertEqual([p["profile"] for p in definitions().profiles], ["u", "pm", "md", "cv", "fd", "q"])

    def test_page_titles(self):
        titles = {p["profile"]: p["title"] for p in definitions().profiles}
        self.assertEqual(titles["u"], "Pulp Parameters")                 # "Pulp " trailing space ignored
        self.assertEqual(titles["md"], "MR deliveries Parameters")
        self.assertEqual(titles["fd"], "Finished goods deliveries Parameters")


class ParameterFormatTests(unittest.TestCase):
    def fields(self):
        return {f["key"]: f for p in definitions().profiles for s in p["sections"] for f in s["fields"]}

    def test_query_format_is_dropdown(self):
        f = self.fields()["q_p10"]
        self.assertEqual(f["type"], "multiselect")
        self.assertEqual(f["source"], "/api/params/options/q-p10")

    def test_pulp_plant_is_plant_dropdown(self):
        defs = definitions()
        self.assertIn("u-p1", defs.plant_ids)
        self.assertEqual(defs.plant_sources["u-p1"], "dim_PULP_production_line")
        self.assertEqual(self.fields()["u_p1"]["type"], "select")

    def test_pulp_line_depends_on_pulp_plant(self):
        self.assertEqual(self.fields()["u_p2"]["dependsOn"], "u_p1")


class DatatypeInferenceTests(unittest.TestCase):
    def test_names(self):
        cases = {
            "ProdDate": "date", "firstConsumptionDate": "date", "ProdDateTime": "datetime",
            "LoadTimestamp": "datetime", "ProdTime": "time", "LastUpdate": "string",
            "OrderNumber": "string", "": "string",
        }
        for column, expected in cases.items():
            self.assertEqual(_infer_datatype(column), expected, column)

    def test_empty_datatype_in_catalog(self):
        cols = {c.column: c.datatype for c in catalog().reports["u3"].columns}
        self.assertEqual(cols["ProdDate"], "date")
        self.assertEqual(cols["OrderNumber"], "string")

    def test_inferred_date_range_query(self):
        query, binds, _ = build_query(catalog(), "pulp", "u3", GlobalParams(u_p4="2026-01-01", u_p5="2026-01-31"))
        self.assertIn("DATE(t.`ProdDate`) >=", query)
        self.assertIn("DATE(t.`ProdDate`) <=", query)
        self.assertIn("2026-01-31", binds.values())


class ReportSettingsTests(unittest.TestCase):
    def test_sc_header_spelling(self):
        cat = catalog(settings=None)
        self.assertEqual(cat.reports["p3"].sc_column.column, "BatchId")   # isSCcparameter = 1

    def test_title_badge_info(self):
        cat = catalog()
        self.assertEqual(cat.reports["u3"].title, "Pulp batches")
        self.assertEqual(cat.reports["u3"].badge, "U-3")
        self.assertEqual(cat.report_info["v_pulp_prodorders_details"], "Details about pulp batches")

    def test_not_connected_reports_leave_sync(self):
        cat = catalog()
        self.assertIsNone(cat.reports["u3"].sc_column)
        self.assertIsNone(cat.reports["q1"].sc_column)
        self.assertFalse(cat.affected("u3"))
        self.assertFalse(cat.affected("q1"))
        self.assertFalse(cat.affected("u2"))          # slave follows its master
        self.assertTrue(cat.affected("p3"))
        self.assertTrue(cat.affected("fd2"))
        self.assertFalse(any(w.startswith("Section 'q1': master without isSCparameter") for w in cat.warnings))

    def test_without_isscconnected_column_old_behaviour(self):
        settings = [{k: v for k, v in r.items() if k != "isSCconnected"} for r in REPORT_SETTINGS]
        cat = catalog(settings)
        self.assertTrue(cat.affected("q1"))           # sk_pk_tu fallback, as in Sprint 5
        self.assertTrue(cat.affected("u2"))

    def test_metadata(self):
        reports = {r["section"]: r for r in catalog().metadata()["reports"]}
        self.assertEqual(reports["u3"]["badge"], "U-3")
        self.assertEqual(reports["u3"]["order"], 3)
        self.assertFalse(reports["u3"]["sc_affected"])
        self.assertTrue(reports["p3"]["sc_affected"])
        self.assertEqual(reports["u2"]["page"], "pulp")

    def test_not_connected_master_is_never_a_seed(self):
        # order typed on Quality and Pulp only: those masters do not follow SYNC -> no supply chain model
        params = GlobalParams(q_p1=multi("300123"), u_p6=multi("1000"))
        self.assertIsNone(build_sc_query(catalog(), params))

    def test_connected_master_is_a_seed(self):
        _, _, seeds = build_sc_query(catalog(), GlobalParams(pm_order_number=multi("123")))
        self.assertEqual([s["section"] for s in seeds], ["p3"])


class SyncAndTests(unittest.TestCase):
    def test_and_between_parameters_and_supply_chain(self):
        query, _, _ = build_query(
            catalog(), "papermaking", "p3",
            GlobalParams(pm_order_number=multi("123"), pm_reel_batch_id=multi("MR_1")),
            sc_units=["MR_1", "CR_2"],
        )
        self.assertIn(") AND (", query)
        self.assertNotIn(") OR (", query.split("\n")[0])
        self.assertIn(") AND t.`BatchId` IN (SELECT explode(split(", query)

    def test_supply_chain_only(self):
        query, _, _ = build_query(catalog(), "papermaking", "p3", GlobalParams(), sc_units=["MR_1"])
        self.assertIn("WHERE t.`BatchId` IN (SELECT explode(split(", query)

    def test_no_sync_keeps_and_only(self):
        query, _, _ = build_query(
            catalog(), "papermaking", "p3",
            GlobalParams(pm_order_number=multi("123"), pm_reel_batch_id=multi("MR_1")),
        )
        self.assertIn(") AND (", query)
        self.assertNotIn("explode", query)

    def test_not_connected_report_ignores_units(self):
        query, _, meta = build_query(catalog(), "quality", "q1", GlobalParams(q_p1=multi("1")), sc_units=["MR_1"])
        self.assertNotIn("explode", query)
        self.assertFalse(meta["supply_chain"])


class DateRangeTests(unittest.TestCase):
    """B3: FROM and TO of the same column are one condition (AND), AND with the others."""

    def where(self, **params):
        query, binds, _ = build_query(catalog(), "pulp", "u3", GlobalParams(**params))
        return query.split("\n")[0], binds

    def test_from_and_to_are_one_condition(self):
        where, _ = self.where(u_p4="2026-01-01", u_p5="2026-01-31")
        self.assertIn("(DATE(t.`ProdDate`) >= CAST(:p0 AS DATE) AND DATE(t.`ProdDate`) <= CAST(:p1 AS DATE))", where)
        self.assertNotIn(") AND (DATE(t.`ProdDate`) <=", where)

    def test_range_and_other_parameters(self):
        where, binds = self.where(u_p4="2026-01-01", u_p5="2026-01-31", u_p6=multi("1000"))
        self.assertIn("(CAST(t.`OrderNumber` AS STRING) IN (", where)
        self.assertIn(") AND (DATE(t.`ProdDate`) >=", where)
        self.assertIn("AND DATE(t.`ProdDate`) <=", where)
        self.assertEqual(sorted(binds.values()), ["1000", "2026-01-01", "2026-01-31"])

    def test_only_from(self):
        where, _ = self.where(u_p4="2026-01-01")
        self.assertIn("(DATE(t.`ProdDate`) >= CAST(:p0 AS DATE))", where)
        self.assertNotIn("<=", where)

    def test_range_with_supply_chain(self):
        query, _, meta = build_query(
            catalog(), "papermaking", "p3",
            GlobalParams(pm_order_number=multi("1")), sc_units=["MR_1"],
        )
        self.assertIn(") AND t.`BatchId` IN (SELECT explode(split(", query)
        self.assertTrue(meta["supply_chain"])


class PlantFilterTests(unittest.TestCase):
    """The plant dropdown sends PlantCodeName: an ID column matches PlantId, a name column matches PlantCodeName."""

    def first_cte(self, rows):
        definitions()
        query, _, _ = build_query(ReportCatalog(rows), "papermaking", "p3",
                                  GlobalParams(plant_code_name="ESF1 - Valls", pm_order_number=multi("1")))
        return query.split("\n")[0]

    def test_id_column_matches_plant_id(self):
        where = self.first_cte(catalog_rows())
        self.assertIn("(t.`PlantId` IN (SELECT DISTINCT `PlantId` FROM", where)
        self.assertIn(") AND (", where)

    def test_name_column_matches_plant_code_name(self):
        rows = [r for r in catalog_rows() if r["FieldID"] != "pm-c3"]
        rows.append(row("pm-c3", "Papermaking", "p3", "v_PM_ProdOrders_details", "PlantCodeName", 1, "pm-p1",
                        sc=0, sc_header="isSCcparameter"))
        where = self.first_cte(rows)
        self.assertIn("(t.`PlantCodeName` IN (SELECT DISTINCT `PlantCodeName` FROM", where)
        self.assertNotIn("SELECT DISTINCT `PlantId`", where)


class LinkedParameterTests(unittest.TestCase):
    PAIRS = (("cv-p5", "fd-p6", "Batch ID"), ("cv-p6", "fd-p7", "SSCC"), ("cv-p3", "fd-p10", "Material ID"))

    def test_same_field(self):
        definitions()
        for owner, alias, _ in self.PAIRS:
            self.assertEqual(PARAMETERS[owner].key, PARAMETERS[alias].key)

    def test_fields_shown_on_both_pages(self):
        profiles = {p["profile"]: p for p in definitions().profiles}
        fd = {f["key"]: f for s in profiles["fd"]["sections"] for f in s["fields"]}
        cv = {f["key"]: f for s in profiles["cv"]["sections"] for f in s["fields"]}
        for owner, _, label in self.PAIRS:
            key = PARAMETERS[owner].key
            self.assertIn(key, fd)
            self.assertEqual(fd[key]["label"], label)
            self.assertTrue(fd[key]["linked"].startswith("Linked with Converting"))
            self.assertTrue(cv[key]["linked"].startswith("Linked with Finished goods deliveries"))

    def test_alias_ids_filter_the_same_value(self):
        params = GlobalParams(zfin_batch_id=multi("B1"), zfin_sscc=multi("S1"), zfin_material_id=multi("M1"))
        query, binds, _ = build_query(catalog(), "finisheddeliveries", "fd2", params)
        self.assertIn("t.`BatchId`", query)
        self.assertIn("t.`SSCC`", query)
        self.assertIn("t.`MaterialId`", query)
        self.assertTrue({"B1", "S1", "M1"} <= set(binds.values()))

    def test_alias_ids_known_without_definitions(self):
        # master_config_global_param unreadable: Finished goods deliveries reports must still work.
        # Checked in a fresh interpreter, because other tests already loaded the definitions.
        code = "import params; print(all(a in params.PARAMETERS for a in ('fd-p6', 'fd-p7', 'fd-p10')))"
        result = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, timeout=60,
                                cwd=os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
        self.assertEqual(result.stdout.strip(), "True", result.stderr)


if __name__ == "__main__":
    unittest.main()