"""Wires the materials pipeline (service, worker, liveness key) for the API and the worker."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path

from app.axiom.interfaces import EmbeddingProvider
from app.config import Settings
from app.db import Database
from app.materials.extractors.pdf import PdfExtractor
from app.materials.indexer import Indexer
from app.materials.processor import Processor
from app.materials.service import Materials
from app.materials.store import OriginalStore
from app.materials.types import Extractor, Kind
from app.materials.worker import MaterialWorker, WorkerHeartbeat
from app.redis_client import RedisClient
from app.services.concepts import ConceptCatalogService
from app.services.lectures import LectureService


@dataclass(frozen=True)
class MaterialsRuntime:
    materials: Materials
    worker: MaterialWorker
    heartbeat: WorkerHeartbeat
    store: OriginalStore

    @classmethod
    def build(
        cls,
        settings: Settings,
        db: Database,
        embeddings: EmbeddingProvider,
        redis: RedisClient,
        lectures: LectureService,
        concepts: ConceptCatalogService,
    ) -> MaterialsRuntime:
        store = OriginalStore(Path(settings.materials_dir))
        extractors: Mapping[Kind, Extractor] = {"pdf": PdfExtractor(settings)}
        materials = Materials(db, settings, store, extractors, lectures)
        processor = Processor(
            db=db,
            settings=settings,
            store=store,
            extractors=extractors,
            indexer=Indexer(db, embeddings),
            concepts=concepts,
        )
        heartbeat = WorkerHeartbeat(redis)
        worker = MaterialWorker(
            db=db,
            settings=settings,
            processor=processor,
            materials=materials,
            heartbeat=heartbeat,
        )
        return cls(materials=materials, worker=worker, heartbeat=heartbeat, store=store)
