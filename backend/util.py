from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from email.message import EmailMessage
from datetime import datetime, timedelta, timezone
from email.utils import make_msgid
import logging
import mimetypes
import re
import smtplib
from typing import Any, Awaitable, Callable, Dict, Literal, Optional

from bson import ObjectId
import dateutil.parser
import gridfs
from jinja2 import TemplateNotFound
from jwcrypto import jwk
import nh3
from pymongo import MongoClient
from pymongo.database import Database
import time
import tornado.ioloop

from exceptions import InvalidFileNameError, ProfileDoesntExistException
import global_vars
from resources.network.profile import Profiles

logger = logging.getLogger(__name__)

_mongo_client = None

# sending an email (smtp and the keycloak lookup of the address) blocks for
# quite a while, so it is done in this thread pool instead of on the event loop
_email_executor = ThreadPoolExecutor(max_workers=4, thread_name_prefix="email")

# uploading, copying and deleting user files (group file shares, chat attachments)
# moves large amounts of data through gridfs, which would block the event loop (and
# with it every other request and the socket.io connections) for that long, so it
# runs in this pool. The small size also limits how many large files are held in
# memory at once
_file_executor = ThreadPoolExecutor(max_workers=4, thread_name_prefix="files")

# path separators and control characters are not allowed in file names
_INVALID_FILE_NAME_CHARS = re.compile(r"[\\/\x00-\x1f\x7f]")

# the markup the rich text editor of posts and comments produces, keep in line
# with `sanitizedText()` in the frontend (components/network/sanitizedText.tsx)
RICH_TEXT_TAGS = {"br", "div", "p", "b", "i", "u", "strike", "ul", "ol", "li", "a"}
RICH_TEXT_ATTRIBUTES = {"a": {"href"}}
RICH_TEXT_URL_SCHEMES = {"http", "https", "mailto"}


@contextmanager
def get_mongodb():
    global _mongo_client
    if _mongo_client is None:
        # tz_aware makes pymongo return datetimes as timezone-aware UTC instead of
        # naive ones, so that serialized timestamps carry their offset (see `utcnow()`)
        _mongo_client = MongoClient(
            global_vars.mongodb_host,
            global_vars.mongodb_port,
            username=global_vars.mongodb_username,
            password=global_vars.mongodb_password,
            tz_aware=True,
        )

    yield _mongo_client[global_vars.mongodb_db_name]


def utcnow() -> datetime:
    """
    the current time as a timezone-aware datetime in UTC.

    Pymongo stores naive datetimes as if they were UTC,
    so a naive local time on a host that doesn't run in UTC ends up shifted
    by the host's UTC offset (e.g. freshly created posts then don't show up
    in the timeline until that offset has passed). Timezone-aware datetimes
    are converted to UTC by pymongo and serialize with their offset, which
    lets clients convert them to their own timezone unambiguously.
    """

    return datetime.now(timezone.utc)


def as_utc(timestamp: datetime) -> datetime:
    """
    convert the datetime into a timezone-aware datetime in UTC. Naive
    datetimes are interpreted as UTC, because that is how pymongo stores them.
    """

    if timestamp.tzinfo is None:
        return timestamp.replace(tzinfo=timezone.utc)

    return timestamp.astimezone(timezone.utc)


def parse_object_id(obj_id: str | ObjectId | dict) -> ObjectId:
    """
    parse a str-representation of a mongodb objectid into an
    actual ObjectId-object. If the input id is already an ObjectId,
    it is returned unchanged. Its extended json representation
    (`{"$oid": "<str>"}`, e.g. in an export of the db) is understood as well.
    :param obj_id: the id to be transformed into a bson.ObjectId-object
    :return: the id as a bson.ObjectId
    """

    if obj_id is None:
        raise TypeError("_id cannot be None")

    if isinstance(obj_id, dict) and list(obj_id) == ["$oid"]:
        obj_id = obj_id["$oid"]

    if isinstance(obj_id, ObjectId):
        return obj_id
    elif isinstance(obj_id, str):
        return ObjectId(obj_id)
    else:
        raise TypeError("""invalid object_id type,
            can either be 'str', 'bson.ObjectId' or '{{"$oid": str}}',
            got: '{}'
            """.format(type(obj_id)))


# the key inside a gridfs file's `metadata` that holds its mime type
# (`metadata.content_type`, snake_case like every other field of the platform).
# PyMongo 4 deprecates (and PyMongo 5 removes) the `content_type` properties
# of GridIn/GridOut, i.e. the top-level `contentType` field of the file
# document. The recommended replacement is to keep the mime type in `metadata`.
GRIDFS_CONTENT_TYPE_KEY = "content_type"


def gridfs_put(
    fs: gridfs.GridFS,
    data: Any,
    filename: str,
    content_type: Optional[str],
    uploader: str,
    **kwargs: Any,
) -> Any:
    """
    store a file in gridfs, keeping the mime type and the uploader in the
    file's `metadata` (see `GRIDFS_CONTENT_TYPE_KEY`). `data` is either bytes
    or a file-like object (e.g. another `GridOut`), which is read in chunks.
    Any further keyword arguments (e.g. `_id`) are passed on to `GridFS.put()`.
    Returns the _id of the stored file.
    """

    return fs.put(
        data,
        filename=filename,
        metadata={GRIDFS_CONTENT_TYPE_KEY: content_type, "uploader": uploader},
        **kwargs,
    )


def gridfs_content_type(grid_file: gridfs.GridOut) -> Optional[str]:
    """
    read the mime type of a gridfs file from its metadata. Files that were
    stored before the switch to metadata carry the mime type in the legacy
    top-level `contentType` field instead, which is read as a raw document
    field here (not via the deprecated `content_type` property).
    """

    metadata = grid_file.metadata or {}
    if metadata.get(GRIDFS_CONTENT_TYPE_KEY):
        return metadata[GRIDFS_CONTENT_TYPE_KEY]

    return getattr(grid_file, "contentType", None)


def parse_datetime(timestamp: str | datetime) -> Optional[datetime]:
    """
    parse the timestamp into a timezone-aware datetime in UTC (see `as_utc()`),
    so that values from the db and values from requests (e.g. date-only strings)
    can be compared and subtracted without mixing naive and aware datetimes.
    """

    if timestamp is None or timestamp == "":
        return None

    if not isinstance(timestamp, datetime):
        # dateutil parses guesses format, best bet is to use ISO8601 despite
        timestamp = dateutil.parser.parse(timestamp)

    return as_utc(timestamp)


def timedelta_to_seconds(timedelta_obj: timedelta) -> float:
    if not isinstance(timedelta_obj, timedelta):
        raise TypeError(
            """expected type `datetime.timedelta` for parameter `timedelta_obj`,
                got {}""".format(type(timedelta_obj))
        )

    return timedelta_obj.total_seconds()


def seconds_to_timedelta(seconds: float | int) -> timedelta:
    if not isinstance(seconds, (float, int)):
        raise TypeError("""expected type `float` or `int` for parameter `seconds`,
                got {}""".format(type(seconds)))
    return timedelta(seconds=seconds)


_kc_public_key, _kc_public_key_ts = None, 0.0


def validate_keycloak_jwt(jwt_token: str) -> Dict:
    """
    Decodes and validates the JWT access token issued by Keycloak.

    The public key of Keycloak is cached for 3600s.

    Returns the decoded token info as a dict if it is valid, raises one of the following
    errors otherwise:

        - `keycloak.KeycloakGetError` : could not retrieve the public key of keycloak
        - `jose.exceptions.JWTError` : token did not validate
    """

    global _kc_public_key, _kc_public_key_ts

    # abort if no token was supplied at all
    if not jwt_token or jwt_token in ("undefined", "null", ""):
        raise ValueError("no token")

    if _kc_public_key is None or time.monotonic() - _kc_public_key_ts > 3600:
        pem = f"-----BEGIN PUBLIC KEY-----\n{global_vars.keycloak.public_key()}\n-----END PUBLIC KEY-----"
        _kc_public_key, _kc_public_key_ts = (
            jwk.JWK.from_pem(pem.encode()),
            time.monotonic(),
        )
    return global_vars.keycloak.decode_token(jwt_token, key=_kc_public_key)


def json_serialize_response(dictionary: dict) -> dict:
    """
    recursively traverse the (variably) nested dict to find any fields that
    require a transformation from its object representation into a str.
    Fields that are transformed are those whose type is an instances of `ObjectId`
    and `datetime.datetime`.
    Parse those values using the `str()` function (for ObjectId's),
    or the `.isoformat()` function (for datetimes, in UTC with offset).
    """

    for key in dictionary:
        # check for keys whose values need to be transformed
        if isinstance(dictionary[key], ObjectId):
            dictionary[key] = str(dictionary[key])
        elif isinstance(dictionary[key], datetime):
            # always carry the offset, so clients don't have to guess the timezone
            dictionary[key] = as_utc(dictionary[key]).isoformat()

        # if it is a nested dict, recursively run on subdict
        # and reassemble it
        elif isinstance(dictionary[key], dict):
            dictionary[key] = json_serialize_response(dictionary[key])

        # if it is a list, there are two options:
        # either the entries in the list are ObjectIds themselves, in that
        # case transform them as str's and reassemble the list,
        # or the list contains dicts again, in which case we run recursively
        # on each of those subdicts again.
        # This can be seen as an exclusive-or, meaning mixed-lists may cause
        # strange or undesired behaviour.
        elif isinstance(dictionary[key], list):
            for elem in dictionary[key]:
                if isinstance(elem, ObjectId):
                    dictionary[key][dictionary[key].index(elem)] = str(elem)
                elif isinstance(elem, dict):
                    elem = json_serialize_response(elem)

    return dictionary


def _construct_email_header(
    recipient_name: str | None, recipient_email: str, subject: str | None
) -> EmailMessage:
    """
    Create a new `EmailMessage` object and set `From`, `To` and `Subject` fields
    according to the given parameters.
    If `recipient_name` is given, use 'Name <email>' format for the recipient,
    otherwise just use the email.
    Likewise, `subject` uses a default fallback if not given.

    Returns the `EmailMessage` object.
    """

    msg = EmailMessage()
    msg["From"] = "VE-Collab Plattform NoReply <{}>".format(global_vars.smtp_username)
    msg["To"] = (
        "{} <{}>".format(recipient_name, recipient_email)
        if recipient_name is not None
        else recipient_email
    )
    msg["Subject"] = (
        subject if subject is not None else "neue Benachrichtung auf VE-Collab"
    )

    return msg


def _exchange_username_for_display_name(username: str, db: Database) -> str | None:
    """
    Exchange a username (which could be cryptic) for a more human-readable
    display name (first & last name), if the user exists in the database and return it.
    Otherwise, return None.
    """

    profile_manager = Profiles(db)
    try:
        profile = profile_manager.get_profile(
            username, projection={"first_name": True, "last_name": True}
        )
        return "{} {}".format(profile["first_name"], profile["last_name"])
    except ProfileDoesntExistException:
        return None


def _append_msg_text(
    db: Database,
    msg: EmailMessage,
    display_name: str,
    template: Literal[
        "reminder_evaluation.html",
        "reminder_good_practise_examples.html",
        "reminder_icebreaker.html",
        "space_invitation.html",
        "space_join_request.html",
        "ve_invitation.html",
        "ve_invitation_reply.html",
        "new_messages.html",
        "achievement_level_up.html",
        "plan_access_granted.html",
        "plan_added_as_partner.html",
        "email_invitation.html",
        "email_invitation_with_plan.html",
        "report_submitted.html",
        "content_deleted_due_to_report.html",
    ],
    payload: Dict,
) -> None:
    """
    Depending on the chosen template, set the alternative text for the email.
    This text is displayed in case the email client does not render the html content
    and therefore functions as a fallback.

    Some templates require additional information, which is extracted from the `payload`
    and / or taken from the database, to which an open connection is passed as `db`.

    Attention: as a side effect, the `payload` is modified in place for some templates to
    ensure correct rendering not only of the alternative text, but also of the html content.
    Therefore, this function should be called before setting the html content (in `send_mail()`)
    """

    # set text according to the chosen template
    text = ""
    if template == "reminder_evaluation.html":
        with open("assets/email_templates/reminder_evaluation.txt", "r") as f:
            text = f.read()
            text = text.format(display_name, payload["material_link"])

    elif template == "reminder_good_practise_examples.html":
        with open(
            "assets/email_templates/reminder_good_practise_examples.txt", "r"
        ) as f:
            text = f.read()
            text = text.format(
                display_name, payload["material_link"], payload["designer_dashboard"]
            )

    elif template == "reminder_icebreaker.html":
        with open("assets/email_templates/reminder_icebreaker.txt", "r") as f:
            text = f.read()
            text = text.format(display_name, payload["material_link"])

    elif template == "space_invitation.html":
        sender_display_name = _exchange_username_for_display_name(
            payload["invitation_sender"], db
        )

        if sender_display_name is None:
            sender_display_name = "einem/r anderen Nutzer:in"

        payload["invitation_sender"] = sender_display_name

        with open("assets/email_templates/space_invitation.txt", "r") as f:
            text = f.read()
            text = text.format(
                recipient_name=(display_name),
                invitation_sender=(sender_display_name),
                space_name=payload["space_name"],
            )

    elif template == "space_join_request.html":
        sender_display_name = _exchange_username_for_display_name(
            payload["join_request_sender"], db
        )

        if sender_display_name is None:
            sender_display_name = "Ein/e andere/r Nutzer:in"

        payload["join_request_sender"] = sender_display_name

        with open("assets/email_templates/space_join_request.txt", "r") as f:
            text = f.read()
            text = text.format(
                recipient_name=(display_name),
                join_request_sender=(sender_display_name),
                space_name=payload["space_name"],
                space_id=payload["space_id"],
            )

    elif template == "ve_invitation.html":
        sender_display_name = _exchange_username_for_display_name(payload["from"], db)

        if sender_display_name is None:
            sender_display_name = "Ein/e andere/r Nutzer:in"
        payload["from"] = sender_display_name

        # delete plan_id and message from the payload if they are not set
        # for correct rendering in the email template
        if payload["plan_id"] is None or payload["plan_id"] == "":
            del payload["plan_id"]
        if payload["message"] is None or payload["message"] == "":
            del payload["message"]

        with open("assets/email_templates/ve_invitation.txt", "r") as f:
            text = f.read()
            text = text.format(
                recipient_name=(display_name),
                invitation_sender_name=(sender_display_name),
                message=payload["message"] if "message" in payload else "",
            )

    elif template == "ve_invitation_reply.html":
        invitation_recipient_name = _exchange_username_for_display_name(
            payload["from"], db
        )

        if invitation_recipient_name is None:
            invitation_recipient_name = "Ein/e andere/r Nutzer:in"

        payload["from"] = invitation_recipient_name

        # depending on the accepted flag, the alternative text is different
        if payload["accepted"]:
            with open(
                "assets/email_templates/ve_invitation_reply_success.txt", "r"
            ) as f:
                text = f.read()
                text = text.format(
                    recipient_name=(display_name),
                    invitation_recipient_name=invitation_recipient_name,
                )
        else:
            with open(
                "assets/email_templates/ve_invitation_reply_failure.txt", "r"
            ) as f:
                text = f.read()
                text = text.format(
                    recipient_name=(display_name),
                    invitation_recipient_name=invitation_recipient_name,
                )

    elif template == "new_messages.html":
        with open("assets/email_templates/new_messages.txt", "r") as f:
            text = f.read()
            text = text.format(
                recipient_name=display_name,
                unread_messages_amount=payload["unread_messages_amount"],
                unread_rooms_amount=payload["unread_rooms_amount"],
            )

    elif template == "achievement_level_up.html":
        with open("assets/email_templates/achievement_level_up.txt", "r") as f:
            text = f.read()
            text = text.format(
                recipient_name=display_name,
                achievement_type=(
                    "Social" if payload["achievement_type"] == "social" else "VE"
                ),
                level=payload["level"],
                edit_profile_link="https://ve-collab.org/profile/edit",
            )

    elif template == "plan_access_granted.html":
        with open("assets/email_templates/plan_access_granted.txt", "r") as f:
            text = f.read()
            text = text.format(
                recipient_name=display_name,
                plan_name=payload["plan_name"],
                plan_id=payload["plan_id"],
                author=payload["author"],
                read=payload["read"],
                write=payload["write"],
            )

    elif template == "plan_added_as_partner.html":
        with open("assets/email_templates/plan_added_as_partner.txt", "r") as f:
            text = f.read()
            text = text.format(
                recipient_name=display_name,
                plan_name=payload["plan_name"],
                plan_id=payload["plan_id"],
                author=payload["author"],
            )

    elif template == "email_invitation_with_plan.html":
        with open("assets/email_templates/email_invitation_with_plan.txt", "r") as f:
            text = f.read()
            text = text.format(
                recipient_name=display_name,
                sender=payload["sender"],
                message=payload["message"],
                invitation_id=payload["invitation_id"],
                plan_name=payload["plan_name"],
            )

    elif template == "email_invitation_with_plan.html":
        with open("assets/email_templates/email_invitation_with_plan.txt", "r") as f:
            text = f.read()
            text = text.format(
                recipient_name=display_name,
                sender=payload["sender"],
                message=payload["message"],
            )
    elif template == "report_submitted.html":
        with open("assets/email_templates/report_submitted.txt", "r") as f:
            text = f.read()

    elif template == "content_deleted_due_to_report.html":
        with open("assets/email_templates/content_deleted_due_to_report.txt", "r") as f:
            text = f.read()
            text = text.format(
                recipient_name=display_name, content_type=payload["type"]
            )

    else:
        raise ValueError("Invalid template name: {}".format(template))

    # set msg text and return
    msg.set_content(text)
    return msg


def run_in_file_executor(func: Callable[..., Any], *args) -> Awaitable[Any]:
    """
    Run the blocking `func` (e.g. storing a file in gridfs) with the given `args`
    in the file thread pool, so that the event loop is not blocked meanwhile.

    Returns an awaitable that resolves to the result of `func`, or raises
    its exception.
    """

    return tornado.ioloop.IOLoop.current().run_in_executor(_file_executor, func, *args)


def validate_file_name(name: str, max_length: int = 255) -> str:
    """
    validate the name of a user file (or folder) and return it stripped of
    surrounding whitespace.

    Raises `InvalidFileNameError` if the name is not a string, empty,
    longer than `max_length` or contains path separators or control characters.
    """

    if not isinstance(name, str):
        raise InvalidFileNameError("name has to be a string")

    name = name.strip()

    if not name or name in (".", ".."):
        raise InvalidFileNameError("name must not be empty")

    if len(name) > max_length:
        raise InvalidFileNameError(
            "name exceeds maximum length of {}".format(max_length)
        )

    if _INVALID_FILE_NAME_CHARS.search(name):
        raise InvalidFileNameError("name contains forbidden characters")

    return name


def content_type_of(file_name: str) -> str:
    """
    derive the mime type of a user file from its name. The type a client sends
    along is not trusted, so that the stored type always matches the
    extension (e.g. no "text/html" for a "picture.png").
    """

    return mimetypes.guess_type(file_name)[0] or "application/octet-stream"


def sanitize_html(html: str) -> str:
    """
    reduce the `html` of a post or comment to the markup the rich text editor
    produces (`RICH_TEXT_TAGS`), so that nothing else is ever stored: no
    scripts, event handlers, styles, other elements or attributes and no links
    other than http(s) and mailto. The text of removed elements is kept,
    except for the content of scripts and styles. Plain text comes out HTML
    escaped.

    Raises `TypeError` if `html` is not a string.
    """

    if not isinstance(html, str):
        raise TypeError("html has to be a string, got '{}'".format(type(html)))

    return nh3.clean(
        html,
        tags=RICH_TEXT_TAGS,
        attributes=RICH_TEXT_ATTRIBUTES,
        url_schemes=RICH_TEXT_URL_SCHEMES,
        link_rel=None,
    )


def run_in_email_executor(func: Callable[..., Any], *args) -> Awaitable[Any]:
    """
    Run the blocking `func` (e.g. `send_email`) with the given `args` in the email
    thread pool, so that the event loop is not blocked while the mail is sent.

    Returns an awaitable that resolves to the result of `func`, or raises
    its exception.
    """

    return tornado.ioloop.IOLoop.current().run_in_executor(_email_executor, func, *args)


def send_email(
    recipient_username: str,
    recipient_email: str,
    subject: str | None,
    template: Literal[
        "reminder_evaluation.html",
        "reminder_good_practise_examples.html",
        "reminder_icebreaker.html",
        "space_invitation.html",
        "space_join_request.html",
        "ve_invitation.html",
        "ve_invitation_reply.html",
        "new_messages.html",
        "achievement_level_up.html",
        "plan_access_granted.html",
        "plan_added_as_partner.html",
        "email_invitation.html",
        "email_invitation_with_plan.html",
        "report_submitted.html",
        "content_deleted_due_to_report.html",
    ],
    payload: Dict,
) -> None:
    """
    Send an Email to the recipient with the given username and email address.

    The email is constructed based on the given template, which is chosen from a
    set of predefined templates in the `assets/email_templates` directory.
    If the template does not exist, an error is logged and the function returns without
    sending an email, i.e. a valid, existing `template` is always required.

    The payload is a dictionary containing arbitrary information that is used to fill
    the placeholders in the email template. The keys in the payload are specific to the
    chosen template and are documented in the respective template files.

    Optionally a `subject` can be set for the email. If None is given, instead a generic
    default is used.

    Returns nothing
    """

    # sanity check: email template exists
    try:
        global_vars.email_template_env.get_template(template)
    except TemplateNotFound:
        logger.error("Email template not found: {}".format(template))
        return

    # setup shenanigans
    mailserver = smtplib.SMTP(global_vars.smtp_host, global_vars.smtp_port)
    mailserver.starttls()
    mailserver.login(global_vars.smtp_username, global_vars.smtp_password)

    # set header and alternative text for the email
    with get_mongodb() as db:
        display_name = _exchange_username_for_display_name(recipient_username, db)
        if display_name is None:
            if recipient_username is None:
                display_name = "Nutzer:in"
            else:
                display_name = recipient_username

        msg = _construct_email_header(display_name, recipient_email, subject)

        # alt text is used in case clients dont want to render the html
        msg = _append_msg_text(db, msg, display_name, template, payload)

    # image cid's for vecollab logo and funding icons
    logo_cid = make_msgid(domain="ve-collab.org")
    logo_cid_bare = logo_cid.strip("<>")
    bmbf_cid = make_msgid(domain="ve-collab.org")
    bmbf_cid_bare = bmbf_cid.strip("<>")
    eu_cid = make_msgid(domain="ve-collab.org")
    eu_cid_bare = eu_cid.strip("<>")

    # set html mail content based on the chosen template
    template = global_vars.email_template_env.get_template(template)
    rendered = template.render(
        logo_cid=logo_cid_bare,
        bmbf_cid=bmbf_cid_bare,
        eu_cid=eu_cid_bare,
        name=display_name,
        **payload,
    )
    msg.add_alternative(rendered, subtype="html")

    # add images for pre-created cids
    with open("assets/images/logo.png", "rb") as logo:
        maintype, subtype = mimetypes.guess_type(logo.name)[0].split("/")
        msg.get_payload()[1].add_related(
            logo.read(), maintype=maintype, subtype=subtype, cid=logo_cid
        )
    with open("assets/images/bmbf_logo.png", "rb") as bmbf:
        maintype, subtype = mimetypes.guess_type(bmbf.name)[0].split("/")
        msg.get_payload()[1].add_related(
            bmbf.read(), maintype=maintype, subtype=subtype, cid=bmbf_cid
        )
    with open("assets/images/eu_funding.png", "rb") as eu:
        maintype, subtype = mimetypes.guess_type(eu.name)[0].split("/")
        msg.get_payload()[1].add_related(
            eu.read(), maintype=maintype, subtype=subtype, cid=eu_cid
        )

    mailserver.send_message(msg)

    mailserver.quit()


def _is_list_of_str(value) -> bool:
    """
    Returns True if the given value is a non-empty list that contains
    nothing but strings, or False otherwise.
    """

    return (
        isinstance(value, list)
        and len(value) > 0
        and all(isinstance(entry, str) for entry in value)
    )
