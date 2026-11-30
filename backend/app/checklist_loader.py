from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any


@dataclass(frozen=True)
class ChecklistCatalog:
    categories: list[dict[str, Any]]
    valid_item_ids: frozenset[str]
    essential_ids: frozenset[str]
    optional_ids: frozenset[str]
    advanced_ids: frozenset[str]
    category_item_ids: dict[str, list[str]]
    summary: dict[str, int]

    def compute_stats(self, progress: dict[str, str]) -> dict[str, Any]:
        done = 0
        skipped = 0
        essential_done = 0
        essential_skipped = 0
        by_category: dict[str, dict[str, int]] = {}

        for cat in self.categories:
            slug = cat["slug"]
            c_total = len(cat["checklist"])
            c_done = 0
            c_skipped = 0
            for item in cat["checklist"]:
                st = progress.get(item["id"])
                if st == "done":
                    done += 1
                    c_done += 1
                    if item["priority"] == "essential":
                        essential_done += 1
                elif st == "skipped":
                    skipped += 1
                    c_skipped += 1
                    if item["priority"] == "essential":
                        essential_skipped += 1
            c_applicable = c_total - c_skipped
            c_percent = round((c_done / c_applicable) * 100) if c_done > 0 and c_applicable > 0 else 0
            by_category[slug] = {
                "total": c_total,
                "done": c_done,
                "skipped": c_skipped,
                "remaining": max(0, c_total - c_done - c_skipped),
                "percent": c_percent,
            }

        total = len(self.valid_item_ids)
        applicable = total - skipped
        percent = round((done / applicable) * 100) if done > 0 and applicable > 0 else 0

        e_total = len(self.essential_ids)
        e_applicable = e_total - essential_skipped
        e_percent = round((essential_done / e_applicable) * 100) if essential_done > 0 and e_applicable > 0 else 0

        return {
            "total": total,
            "done": done,
            "skipped": skipped,
            "remaining": max(0, total - done - skipped),
            "percent": percent,
            "essential_total": e_total,
            "essential_done": essential_done,
            "essential_skipped": essential_skipped,
            "essential_percent": e_percent,
            "by_category": by_category,
        }


def load_catalog(assets_dir: Path) -> ChecklistCatalog:
    parts_dir = assets_dir / "checklist_parts"
    compiled_path = assets_dir / "checklist_vi.json"

    raw_categories: list[dict[str, Any]] = []
    if parts_dir.is_dir():
        part_files = sorted(parts_dir.glob("*.json"))
        for fp in part_files:
            data = json.loads(fp.read_text(encoding="utf-8"))
            if data.get("slug") == "smart-home":
                continue
            raw_categories.append(data)
    elif compiled_path.is_file():
        loaded = json.loads(compiled_path.read_text(encoding="utf-8"))
        raw_categories = [c for c in loaded if c.get("slug") != "smart-home"]

    raw_categories.sort(key=lambda c: int(c.get("order", 999)))

    valid_ids: set[str] = set()
    essential_ids: set[str] = set()
    optional_ids: set[str] = set()
    advanced_ids: set[str] = set()
    category_item_ids: dict[str, list[str]] = {}

    for cat in raw_categories:
        slug = cat["slug"]
        ids: list[str] = []
        for item in cat.get("checklist", []):
            iid = item["id"]
            valid_ids.add(iid)
            ids.append(iid)
            prio = item.get("priority", "optional")
            if prio == "essential":
                essential_ids.add(iid)
            elif prio == "advanced":
                advanced_ids.add(iid)
            else:
                optional_ids.add(iid)
        category_item_ids[slug] = ids

    summary = {
        "total_categories": len(raw_categories),
        "total_items": len(valid_ids),
        "essential_count": len(essential_ids),
        "optional_count": len(optional_ids),
        "advanced_count": len(advanced_ids),
    }

    return ChecklistCatalog(
        categories=raw_categories,
        valid_item_ids=frozenset(valid_ids),
        essential_ids=frozenset(essential_ids),
        optional_ids=frozenset(optional_ids),
        advanced_ids=frozenset(advanced_ids),
        category_item_ids=category_item_ids,
        summary=summary,
    )
