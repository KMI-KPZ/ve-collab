"""
remove everything the Payload CMS stored in the db, above all to free the
`methods` collection, so that the backend can store the methods there itself
(see `resources.methods.Methods`), and so that nothing of it gets mixed up with
the data of a Payload that may be reintroduced later.

Payload stored its data in the same db as the backend: a collection per
collection of its config (`methods`, `users`, `media`), its internal ones
(`payload-preferences`, `payload-migrations`, ...) and, if versions or drafts
had been enabled, `_<collection>_versions`. The methods were only ever seeded
from `default_methods.json`, so dropping them loses nothing: on its next start,
the backend inserts the methods from `assets/default_methods.json`, under the
`_id`s from the json.

Collections whose names only Payload uses are dropped as they are. `methods`,
`users` and `media` have generic names, so they are only dropped if all of
their documents are Payload's, i.e. they have Payload's `createdAt` timestamp
and lack the `deleted` flag that the backend sets on each of its methods.
Otherwise the collection is left alone with a warning, e.g. once the backend
stored its methods there. So the migration is idempotent.

run once before the backend with the methods starts for the first time,
natively from the backend directory:

    python3 -m migrations.drop_payload_collections

or inside the backend container:

    docker exec backend python3 -m migrations.drop_payload_collections

"""

import logging
from typing import Dict

from pymongo.database import Database

from migrations import connect

logger = logging.getLogger(__name__)

# the collections of the config of Payload
PAYLOAD_COLLECTIONS = ["methods", "users", "media"]
# the internal collections of Payload
PAYLOAD_INTERNAL_COLLECTION_PREFIX = "payload-"
# the versions (and drafts) of the collections of Payload
PAYLOAD_VERSIONS_COLLECTIONS = [
    "_{}_versions".format(collection) for collection in PAYLOAD_COLLECTIONS
]


def is_payload_collection(db: Database, name: str) -> bool:
    """
    whether the collection `name` belongs to Payload. One of the generic names of
    `PAYLOAD_COLLECTIONS` only does if all of its documents are Payload's.
    """

    if name.startswith(PAYLOAD_INTERNAL_COLLECTION_PREFIX):
        return True
    if name in PAYLOAD_VERSIONS_COLLECTIONS:
        return True
    if name not in PAYLOAD_COLLECTIONS:
        return False

    foreign_documents = db[name].count_documents(
        {"$or": [{"deleted": {"$exists": True}}, {"createdAt": {"$exists": False}}]}
    )
    if foreign_documents > 0:
        logger.warning(
            "the %s collection holds %d documents that are not Payload's, left it untouched",
            name,
            foreign_documents,
        )
        return False
    return True


def migrate(db: Database) -> Dict[str, int]:
    """
    drop all collections of Payload (see `is_payload_collection()`) and return the
    number of documents each dropped collection held, by its name. Returns an
    empty dict if there is nothing (left) to drop.
    """

    dropped = {}

    for name in sorted(db.list_collection_names()):
        if not is_payload_collection(db, name):
            continue
        dropped[name] = db[name].count_documents({})
        db.drop_collection(name)

    return dropped


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    with connect() as db:
        dropped = migrate(db)
    if not dropped:
        logger.info("found no collections of Payload to drop")
    for name, documents in dropped.items():
        logger.info(
            "dropped the collection %s of Payload (%d documents)", name, documents
        )
