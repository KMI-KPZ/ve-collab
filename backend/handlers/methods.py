import json
from typing import Optional

from bson.errors import InvalidId

from error_reasons import (
    INVALID_METHOD_VOTE,
    INVALID_OBJECT_ID,
    JSON_PARSING_ERROR,
    METHOD_DOESNT_EXIST,
    MISSING_KEY_IN_HTTP_BODY_SLUG,
)
from exceptions import InvalidMethodVoteError, MethodDoesntExistError
from handlers.base_handler import BaseHandler, auth_needed
from resources.methods import Methods
from resources.network.profile import Profiles
import util


class MethodHandler(BaseHandler):
    def options(self, method_id: Optional[str] = None):
        # no body
        self.set_status(200)
        self.finish()

    def get(self, method_id: Optional[str] = None):
        """
        GET /methods
            get all methods of the methods page, sorted by title.
            Available without being logged in.

            returns:
                200 OK
                {"success": True,
                 "methods": [
                    {"_id": "<id>",
                     "title": "<str>",
                     ... (the other keys of the method in the json)
                     "vote_count": <int>,
                     "average_stars": <float 1-5, null if there are no votes>},
                    ...
                 ]}

        GET /methods/<method_id>
            get one method, the same way as above.
            Available without being logged in.

            returns:
                200 OK
                {"success": True,
                 "method": {"_id": "<id>",
                            "title": "<str>",
                            ...
                            "vote_count": <int>,
                            "average_stars": <float 1-5, null if there are no votes>}}

                400 Bad Request
                (method_id is no valid ObjectId)
                {"success": False,
                 "reason": "invalid_object_id"}

                409 Conflict
                (there is no method with this id, or it was deleted)
                {"success": False,
                 "reason": "method_doesnt_exist"}
        """

        if method_id is None:
            with util.get_mongodb() as db:
                methods = Methods(db).get_methods()

            self.set_status(200)
            self.serialize_and_write({"success": True, "methods": methods})
            return

        try:
            method_id = util.parse_object_id(method_id)
        except InvalidId:
            self.set_status(400)
            self.write({"success": False, "reason": INVALID_OBJECT_ID})
            return

        with util.get_mongodb() as db:
            try:
                method = Methods(db).get_method(method_id)
            except MethodDoesntExistError:
                self.set_status(409)
                self.write({"success": False, "reason": METHOD_DOESNT_EXIST})
                return

        self.set_status(200)
        self.serialize_and_write({"success": True, "method": method})


class MethodVoteHandler(BaseHandler):
    def options(self, method_id: str):
        # no body
        self.set_status(200)
        self.finish()

    @auth_needed
    def get(self, method_id: str):
        """
        GET /methods/<method_id>/votes
            get the votes on a method, the most recently updated first. The
            username of anonymous votes is null, except for the current user's
            own vote. Votes with a username carry the profile snippet of the user
            as their author (null if the user has no profile).

            returns:
                200 OK
                {"success": True,
                 "votes": [
                    {"username": "<str, null if anonymous and not your own>",
                     "author": {"username": "<str>",
                                "first_name": "<str>",
                                "last_name": "<str>",
                                "profile_pic": "<str>",
                                "institution": "<str>",
                                "chosen_achievement": {...} or null,
                                "ve_ready": <bool>}
                               or null (no username or no profile),
                     "stars": <int 1-5>,
                     "comment": "<str or null>",
                     "anonymous": <bool>,
                     "created_at": "<iso datetime>",
                     "updated_at": "<iso datetime>"},
                    ...
                 ]}

                400 Bad Request
                (method_id is no valid ObjectId)
                {"success": False,
                 "reason": "invalid_object_id"}

                401 Unauthorized
                {"status": 401,
                 "reason": "no_logged_in_user"}

                409 Conflict
                (there is no method with this id, or it was deleted)
                {"success": False,
                 "reason": "method_doesnt_exist"}
        """

        try:
            method_id = util.parse_object_id(method_id)
        except InvalidId:
            self.set_status(400)
            self.write({"success": False, "reason": INVALID_OBJECT_ID})
            return

        with util.get_mongodb() as db:
            try:
                votes = Methods(db).get_votes(method_id, self.current_user.username)
            except MethodDoesntExistError:
                self.set_status(409)
                self.write({"success": False, "reason": METHOD_DOESNT_EXIST})
                return

            # only the users whose username is visible get their profile snippet
            usernames = list(
                {vote["username"] for vote in votes if vote["username"] is not None}
            )
            profile_snippets = {
                snippet["username"]: snippet
                for snippet in Profiles(db).get_profile_snippets(usernames)
            }

        for vote in votes:
            vote["author"] = profile_snippets.get(vote["username"])

        self.set_status(200)
        self.serialize_and_write({"success": True, "votes": votes})

    @auth_needed
    def post(self, method_id: str):
        """
        POST /methods/<method_id>/votes
            vote on a method as the current user, replacing their previous vote
            on it, if any. An anonymous vote hides the username from other users.

            http body:
                {"stars": <int 1-5>,
                 "comment": "<str of at most 2000 characters, optional>",
                 "anonymous": <bool, optional, default false>}

            returns:
                200 OK
                (the saved vote and the new summary of the votes on the method)
                {"success": True,
                 "vote": {"username": "<str>",
                          "stars": <int 1-5>,
                          "comment": "<str or null>",
                          "anonymous": <bool>,
                          "created_at": "<iso datetime>",
                          "updated_at": "<iso datetime>"},
                 "vote_count": <int>,
                 "average_stars": <float 1-5>}

                400 Bad Request
                (method_id is no valid ObjectId)
                {"success": False,
                 "reason": "invalid_object_id"}

                400 Bad Request
                (the http body is no valid json)
                {"success": False,
                 "reason": "json_parsing_error"}

                400 Bad Request
                (the http body misses the stars)
                {"success": False,
                 "reason": "missing_key_in_http_body:stars"}

                400 Bad Request
                (stars, comment or anonymous are invalid)
                {"success": False,
                 "reason": "invalid_method_vote"}

                401 Unauthorized
                {"status": 401,
                 "reason": "no_logged_in_user"}

                409 Conflict
                (there is no method with this id, or it was deleted)
                {"success": False,
                 "reason": "method_doesnt_exist"}
        """

        try:
            method_id = util.parse_object_id(method_id)
        except InvalidId:
            self.set_status(400)
            self.write({"success": False, "reason": INVALID_OBJECT_ID})
            return

        try:
            http_body = json.loads(self.request.body)
        except json.JSONDecodeError:
            self.set_status(400)
            self.write({"success": False, "reason": JSON_PARSING_ERROR})
            return

        if not isinstance(http_body, dict) or "stars" not in http_body:
            self.set_status(400)
            self.write(
                {"success": False, "reason": MISSING_KEY_IN_HTTP_BODY_SLUG + "stars"}
            )
            return

        with util.get_mongodb() as db:
            methods = Methods(db)
            try:
                vote = methods.set_vote(
                    method_id,
                    self.current_user.username,
                    http_body["stars"],
                    comment=http_body.get("comment"),
                    anonymous=http_body.get("anonymous", False),
                )
                method = methods.get_method(method_id)
            except InvalidMethodVoteError:
                self.set_status(400)
                self.write({"success": False, "reason": INVALID_METHOD_VOTE})
                return
            except MethodDoesntExistError:
                self.set_status(409)
                self.write({"success": False, "reason": METHOD_DOESNT_EXIST})
                return

        self.set_status(200)
        self.serialize_and_write(
            {
                "success": True,
                "vote": vote,
                "vote_count": method["vote_count"],
                "average_stars": method["average_stars"],
            }
        )

    @auth_needed
    def delete(self, method_id: str):
        """
        DELETE /methods/<method_id>/votes
            delete the vote of the current user on a method.

            returns:
                200 OK
                (the new summary of the votes on the method)
                {"success": True,
                 "vote_count": <int>,
                 "average_stars": <float 1-5, null if there are no votes>}

                400 Bad Request
                (method_id is no valid ObjectId)
                {"success": False,
                 "reason": "invalid_object_id"}

                401 Unauthorized
                {"status": 401,
                 "reason": "no_logged_in_user"}

                409 Conflict
                (there is no method with this id, or it was deleted)
                {"success": False,
                 "reason": "method_doesnt_exist"}
        """

        try:
            method_id = util.parse_object_id(method_id)
        except InvalidId:
            self.set_status(400)
            self.write({"success": False, "reason": INVALID_OBJECT_ID})
            return

        with util.get_mongodb() as db:
            methods = Methods(db)
            try:
                methods.delete_vote(method_id, self.current_user.username)
                method = methods.get_method(method_id)
            except MethodDoesntExistError:
                self.set_status(409)
                self.write({"success": False, "reason": METHOD_DOESNT_EXIST})
                return

        self.set_status(200)
        self.serialize_and_write(
            {
                "success": True,
                "vote_count": method["vote_count"],
                "average_stars": method["average_stars"],
            }
        )
