from collections import Counter
from datetime import datetime, timezone
import logging
from typing import Any, Dict, List, Optional

import bson
from bson import ObjectId
from bson.errors import InvalidId
from pymongo import InsertOne, ReturnDocument, UpdateMany, UpdateOne
from pymongo.collation import Collation
from pymongo.database import Database

from exceptions import InvalidMethodVoteError, MethodDoesntExistError
import util

logger = logging.getLogger(__name__)

# keys of a method that only the backend manages. They are never taken from the
# json of the methods, even if it has them (e.g. because it was copied from the
# db or from an API response), so that merging the json never overwrites votes
BACKEND_MANAGED_KEYS = frozenset(
    {"_id", "votes", "deleted", "vote_count", "average_stars"}
)

# vote settings
MIN_STARS = 1
MAX_STARS = 5
MAX_COMMENT_LENGTH = 2000


class Methods:
    """
    The methods of the methods page. Their content is maintained in
    `assets/default_methods.json`, which is the source of truth for it and is
    merged into the db on every start of the backend (see `merge_from_json()`).
    Logged in users can vote on the methods with 1-5 stars, optionally with a
    comment.

    Deleted methods are kept along with their votes (`deleted` flag),
    so that a method coming back to the json gets them back,
    but are treated as non-existing otherwise.

        {
            "_id": ObjectId,
            ... the content, with the keys exactly as in the json ("title",
                "alternative_title", "course_type", ...)
            "deleted": bool,  # the method is no longer part of the json
            "votes": [
                {
                    "username": str,
                    "stars": int,  # 1-5
                    "comment": str | None,
                    "anonymous": bool,  # others don't get to see the username
                    "created_at": datetime,
                    "updated_at": datetime,
                },
                ...
            ],
        }

    to use this class, acquire a mongodb connection first via::

        with util.get_mongodb() as db:
            methods = Methods(db)
            ...

    """

    def __init__(self, db: Database):
        self.db = db

    def merge_from_json(self, json_methods: List[Dict]) -> Dict[str, int]:
        """
        merge `json_methods` (the list of methods from the json) into the db. The
        json takes precedence for the content of the methods, but the keys of
        `BACKEND_MANAGED_KEYS` are never touched.

        Each method of the json is matched to a stored one in two steps:

        1. by its `_id`, if it has one that is stored
        2. by its title (ignoring case and surplus whitespace) among the stored
           methods that no method of the json matched by `_id`, because editors
           adding a method can't be expected to come up with an `_id`

        A matched method gets the content from the json: changed keys are set,
        keys the json no longer has are removed, and if it was deleted, it is
        restored. A method of the json without a match is inserted, under its
        `_id` if that is a valid ObjectId that is not taken yet. Stored methods
        that no method of the json matches are flagged as `deleted` instead of
        deleting them, so their votes are not lost. Methods of the json without
        a title are skipped.

        :return: the number of `inserted`, `updated` (content changed), `restored`
                 and `deleted` methods
        """

        entries = self._valid_json_entries(json_methods)

        duplicate_titles = [
            title
            for title, count in Counter(
                self._normalize_title(entry["title"]) for entry in entries
            ).items()
            if count > 1
        ]
        if duplicate_titles:
            logger.warning(
                "default methods with duplicate titles, they can only be told apart by their _id: %s",
                duplicate_titles,
            )

        stored_methods = list(
            self.db.methods.find({}, projection={"votes": False}).sort("_id", 1)
        )
        stored_by_id = {method["_id"]: method for method in stored_methods}

        # the _id of each entry in `entries`, None if it has no valid one
        json_ids: List[Optional[ObjectId]] = []
        for entry in entries:
            try:
                json_ids.append(util.parse_object_id(entry.get("_id")))
            except (InvalidId, TypeError):
                json_ids.append(None)

        # index of the entry in `entries` -> the stored method it matches
        matches: Dict[int, Dict] = {}
        matched_ids = set()

        # step 1: match by _id
        for index, json_id in enumerate(json_ids):
            if json_id in stored_by_id and json_id not in matched_ids:
                matches[index] = stored_by_id[json_id]
                matched_ids.add(json_id)

        # step 2: match the remaining entries by title, but only to stored methods
        # that didn't match by _id, so the order of the json doesn't matter
        unmatched_by_title: Dict[str, List[Dict]] = {}
        for method in stored_methods:
            if method["_id"] not in matched_ids and isinstance(
                method.get("title"), str
            ):
                unmatched_by_title.setdefault(
                    self._normalize_title(method["title"]), []
                ).append(method)
        for index, entry in enumerate(entries):
            if index in matches:
                continue
            candidates = unmatched_by_title.get(self._normalize_title(entry["title"]))
            if candidates:
                method = candidates.pop(0)
                matches[index] = method
                matched_ids.add(method["_id"])

        result = {"inserted": 0, "updated": 0, "restored": 0, "deleted": 0}
        operations = []
        taken_ids = set(stored_by_id)

        for index, entry in enumerate(entries):
            content = {
                key: value
                for key, value in entry.items()
                if key not in BACKEND_MANAGED_KEYS
            }
            method = matches.get(index)

            if method is None:
                method_id = json_ids[index]
                if method_id is None or method_id in taken_ids:
                    if entry.get("_id") is not None:
                        logger.warning(
                            "default method '%s' got a new _id, its _id '%s' is no valid ObjectId or taken by another method",
                            entry["title"],
                            entry["_id"],
                        )
                    method_id = ObjectId()
                taken_ids.add(method_id)
                operations.append(
                    InsertOne(
                        {"_id": method_id, **content, "deleted": False, "votes": []}
                    )
                )
                result["inserted"] += 1
                continue

            stored_content = {
                key: value
                for key, value in method.items()
                if key not in BACKEND_MANAGED_KEYS
            }
            to_set = {
                key: value
                for key, value in content.items()
                if key not in stored_content
                or self._differs(stored_content[key], value)
            }
            to_unset = {key: "" for key in stored_content if key not in content}
            if to_set or to_unset:
                result["updated"] += 1
            if method.get("deleted") is not False:
                to_set["deleted"] = False
                if method.get("deleted"):
                    result["restored"] += 1

            update = {}
            if to_set:
                update["$set"] = to_set
            if to_unset:
                update["$unset"] = to_unset
            if update:
                operations.append(UpdateOne({"_id": method["_id"]}, update))

        # flag the stored methods that are no longer part of the json
        missing_ids = [
            method["_id"]
            for method in stored_methods
            if method["_id"] not in matched_ids and method.get("deleted") is not True
        ]
        if missing_ids:
            operations.append(
                UpdateMany({"_id": {"$in": missing_ids}}, {"$set": {"deleted": True}})
            )
            result["deleted"] = len(missing_ids)

        if operations:
            self.db.methods.bulk_write(operations)

        return result

    def get_methods(self) -> List[Dict]:
        """
        get all methods that are not deleted, sorted by title. Each one has its
        content and a summary of its votes, i.e. their `vote_count` and the
        `average_stars` (None without votes), but not the votes themselves.
        """

        return list(
            self.db.methods.aggregate(
                self._summary_pipeline({}) + [{"$sort": {"title": 1}}],
                collation=Collation(locale="de"),
            )
        )

    def get_method(self, method_id: str | ObjectId) -> Dict:
        """
        get the method with this `method_id`, like in `get_methods()`.

        Raises `MethodDoesntExistError` if there is no such method or it is deleted.
        """

        method_id = util.parse_object_id(method_id)

        methods = list(
            self.db.methods.aggregate(self._summary_pipeline({"_id": method_id}))
        )
        if not methods:
            raise MethodDoesntExistError()
        return methods[0]

    def get_votes(
        self, method_id: str | ObjectId, requesting_username: str
    ) -> List[Dict]:
        """
        get the votes on the method, the most recently updated first, as the user
        `requesting_username` gets to see them: the username of anonymous votes
        is None, except for the user's own vote.

        Raises `MethodDoesntExistError` if there is no such method or it is deleted.
        """

        method_id = util.parse_object_id(method_id)

        method = self.db.methods.find_one(
            {"_id": method_id, "deleted": {"$ne": True}}, projection={"votes": True}
        )
        if method is None:
            raise MethodDoesntExistError()

        votes = sorted(
            method.get("votes", []), key=lambda vote: vote["updated_at"], reverse=True
        )
        return [self._public_vote(vote, requesting_username) for vote in votes]

    def set_vote(
        self,
        method_id: str | ObjectId,
        username: str,
        stars: int,
        comment: Optional[str] = None,
        anonymous: bool = False,
    ) -> Dict:
        """
        vote on the method in the name of `username` with `stars` (1-5),
        optionally with a `comment` (stripped of surrounding whitespace, an empty
        one is stored as None) and `anonymous`ly, i.e. without others getting to
        see the username. A user has one vote per method, voting again replaces
        the stars, comment and anonymous flag of it.

        Raises `InvalidMethodVoteError` if a value is invalid, and
        `MethodDoesntExistError` if there is no such method or it is deleted.

        :return: the saved vote
        """

        self._validate_vote(stars, comment, anonymous)
        method_id = util.parse_object_id(method_id)
        comment = (comment.strip() or None) if comment is not None else None
        now = datetime.now(timezone.utc)
        own_vote = {"votes": {"$elemMatch": {"username": username}}}

        # replace the vote of the user if there is one
        method = self.db.methods.find_one_and_update(
            {
                "_id": method_id,
                "deleted": {"$ne": True},
                "votes.username": username,
            },
            {
                "$set": {
                    "votes.$.stars": stars,
                    "votes.$.comment": comment,
                    "votes.$.anonymous": anonymous,
                    "votes.$.updated_at": now,
                }
            },
            projection=own_vote,
            return_document=ReturnDocument.AFTER,
        )

        # add it otherwise, the filter on the username makes sure a user never
        # ends up with two votes
        if method is None:
            method = self.db.methods.find_one_and_update(
                {
                    "_id": method_id,
                    "deleted": {"$ne": True},
                    "votes.username": {"$ne": username},
                },
                {
                    "$push": {
                        "votes": {
                            "username": username,
                            "stars": stars,
                            "comment": comment,
                            "anonymous": anonymous,
                            "created_at": now,
                            "updated_at": now,
                        }
                    }
                },
                projection=own_vote,
                return_document=ReturnDocument.AFTER,
            )

        if method is None:
            raise MethodDoesntExistError()
        return method["votes"][0]

    def delete_vote(self, method_id: str | ObjectId, username: str) -> bool:
        """
        delete the vote of `username` on the method.

        Raises `MethodDoesntExistError` if there is no such method or it is deleted.

        :return: whether the user had voted on the method
        """

        method_id = util.parse_object_id(method_id)

        result = self.db.methods.update_one(
            {"_id": method_id, "deleted": {"$ne": True}},
            {"$pull": {"votes": {"username": username}}},
        )
        if result.matched_count == 0:
            raise MethodDoesntExistError()
        return result.modified_count > 0

    def get_votes_of_user(self, username: str) -> List[Dict]:
        """
        get all votes of `username`, including those on deleted methods, each with
        the `method_id` and `method_title` of the method it belongs to
        """

        return [
            {
                "method_id": method["_id"],
                "method_title": method.get("title"),
                **method["votes"][0],
            }
            for method in self.db.methods.find(
                {"votes.username": username},
                projection={
                    "title": True,
                    "votes": {"$elemMatch": {"username": username}},
                },
            )
        ]

    def delete_votes_of_user(self, username: str) -> None:
        """
        delete all votes of `username`, including those on deleted methods
        """

        self.db.methods.update_many(
            {"votes.username": username}, {"$pull": {"votes": {"username": username}}}
        )

    @staticmethod
    def _summary_pipeline(match: Dict) -> List[Dict]:
        """
        aggregation pipeline for the methods matching `match` that are not deleted,
        replacing their votes with the `vote_count` and the `average_stars`
        """

        return [
            {"$match": {**match, "deleted": {"$ne": True}}},
            {
                "$addFields": {
                    "vote_count": {"$size": {"$ifNull": ["$votes", []]}},
                    "average_stars": {"$avg": "$votes.stars"},
                }
            },
            {"$project": {"votes": False, "deleted": False}},
        ]

    @staticmethod
    def _public_vote(vote: Dict, requesting_username: str) -> Dict:
        """
        the `vote` as `requesting_username` gets to see it: without the username,
        if the vote is anonymous and not their own
        """

        if vote["anonymous"] and vote["username"] != requesting_username:
            return {**vote, "username": None}
        return dict(vote)

    @staticmethod
    def _validate_vote(stars: Any, comment: Any, anonymous: Any) -> None:
        """
        raise an `InvalidMethodVoteError` unless `stars` is an integer from
        `MIN_STARS` to `MAX_STARS`, `comment` is None or a string of at most
        `MAX_COMMENT_LENGTH` characters (without surrounding whitespace) and
        `anonymous` is a boolean
        """

        # bool is a subclass of int, but no number of stars
        if (
            not isinstance(stars, int)
            or isinstance(stars, bool)
            or not MIN_STARS <= stars <= MAX_STARS
        ):
            raise InvalidMethodVoteError(
                "stars have to be an integer from {} to {}".format(MIN_STARS, MAX_STARS)
            )

        if comment is not None and (
            not isinstance(comment, str) or len(comment.strip()) > MAX_COMMENT_LENGTH
        ):
            raise InvalidMethodVoteError(
                "comment has to be a string of at most {} characters".format(
                    MAX_COMMENT_LENGTH
                )
            )

        if not isinstance(anonymous, bool):
            raise InvalidMethodVoteError("anonymous has to be a boolean")

    @staticmethod
    def _valid_json_entries(json_methods: List[Any]) -> List[Dict]:
        """
        the methods of the json that can be merged, i.e. objects with a title.
        The others are skipped with a warning.
        """

        entries = []
        for entry in json_methods:
            if (
                not isinstance(entry, dict)
                or not isinstance(entry.get("title"), str)
                or not entry["title"].strip()
            ):
                logger.warning(
                    "skipped a default method without a title: %.200r", entry
                )
                continue
            entries.append(entry)
        return entries

    @staticmethod
    def _differs(stored: Any, value: Any) -> bool:
        """
        whether the `value` of a key in the json differs from the `stored` one.
        They are compared as BSON, because unlike Python's `!=`, it tells apart
        e.g. `1`, `1.0` and `True`.
        """

        return bson.encode({"value": stored}) != bson.encode({"value": value})

    @staticmethod
    def _normalize_title(title: str) -> str:
        """
        the `title` as it is compared when matching methods by title: without
        surplus whitespace and case-insensitive
        """

        return " ".join(title.split()).casefold()
