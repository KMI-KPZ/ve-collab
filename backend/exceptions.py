class PostNotExistingException(Exception):
    pass


class AlreadyLikerException(Exception):
    pass


class NotLikerException(Exception):
    pass


class FilenameCollisionError(Exception):
    pass


class AlreadyFollowedException(Exception):
    pass


class NotFollowedException(Exception):
    pass


class ProfileDoesntExistException(Exception):
    pass


class SpaceDoesntExistError(Exception):
    pass


class SpaceAlreadyExistsError(Exception):
    pass


class AlreadyMemberError(Exception):
    pass


class AlreadyAdminError(Exception):
    pass


class AlreadyRequestedJoinError(Exception):
    pass


class NotRequestedJoinError(Exception):
    pass


class UserNotMemberError(Exception):
    pass


class UserNotInvitedError(Exception):
    pass


class UserNotAdminError(Exception):
    pass


class OnlyAdminError(Exception):
    pass


class FileAlreadyInRepoError(Exception):
    pass


class FileDoesntExistError(Exception):
    pass


class FileNodeDoesntExistError(Exception):
    """The requested file or folder doesn't exist in the space's file share"""

    pass


class NotAFolderError(Exception):
    """The target node is expected to be a folder, but is a file"""

    pass


class NotAFileError(Exception):
    """The target node is expected to be a file, but is a folder"""

    pass


class FolderDepthExceededError(Exception):
    """The operation would nest folders deeper than allowed"""

    pass


class FileTooLargeError(Exception):
    """The uploaded file exceeds the maximum file size"""

    pass


class StorageQuotaExceededError(Exception):
    """The operation would exceed the storage quota of the space"""

    pass


class InvalidFileNameError(Exception):
    """The name of a file or folder is empty, too long or contains forbidden characters"""

    pass


class InvalidMoveTargetError(Exception):
    """A folder cannot be moved into itself or one of its descendants"""

    pass


class ReadOnlyNodeError(Exception):
    """The node is managed by the system (e.g. the post files folder) and cannot be modified"""

    pass


class MissingKeyError(Exception):
    """Model Object initialization is missing a required key"""

    def __init__(self, message, missing_value=None, obj=None) -> None:
        super().__init__(message)
        self.missing_value = missing_value
        self.obj = obj


class NonUniqueTasksError(Exception):
    """Tasks in a Step of a VEPlan do not have unique names to each other"""

    pass


class NonUniqueStepsError(Exception):
    """Steps in a VEPlan do not have unique names to each other"""

    pass


class PlanDoesntExistError(Exception):
    """The requested VEPlan doesn't exist"""

    pass


class PlanAlreadyExistsError(Exception):
    """a VEPlan with this _id already exists"""

    pass


class MaximumFilesExceededError(Exception):
    """The maximum number of files in a repository has been exceeded"""

    pass


class NoReadAccessError(Exception):
    """a user has no read access to a VEPlan"""

    pass


class NoWriteAccessError(Exception):
    """a user has no write access to a VEPlan"""

    pass


class InvitationDoesntExistError(Exception):
    """The requested ve invitation doesn't exist"""

    pass


class NotificationDoesntExistError(Exception):
    """The requested notification doesn't exist"""

    pass


class RoomDoesntExistError(Exception):
    """the requested chatroom doesn't exist"""

    pass


class MessageDoesntExistError(Exception):
    """the requested message doesn't exist"""

    pass


class CommentDoesntExistError(Exception):
    """the requested comment doesn't exist"""

    pass


class ReportDoesntExistError(Exception):
    """the requested report doesn't exist"""

    pass


class InvalidAssessmentAnswersError(Exception):
    """the answers of a teacher profile assessment are incomplete or out of range"""

    pass


class MethodDoesntExistError(Exception):
    """there is no method with this _id, or it was deleted"""

    pass


class InvalidMethodVoteError(Exception):
    """the stars, comment or anonymous flag of a vote on a method are invalid"""

    pass


class MbrAPIError(Exception):
    """any error related to the Mein Bildungsraum API"""

    def __init__(self, message, response=None) -> None:
        super().__init__(message)
        self.response = response


class MbrAPIUnauthorizedError(MbrAPIError):
    """The Mein Bildungsraum API returned a 401 status code"""

    def __init__(self, message, response=None) -> None:
        super().__init__(message, response)


class MbrAPINotFoundError(MbrAPIError):
    """The Mein Bildungsraum API returned a 404 status code"""

    def __init__(self, message, response=None) -> None:
        super().__init__(message, response)


class MbrAPIForbiddenError(MbrAPIError):
    """The Mein Bildungsraum API returned a 403 status code"""

    def __init__(self, message, response=None) -> None:
        super().__init__(message, response)


class MbrAPIBadRequestError(MbrAPIError):
    """The Mein Bildungsraum API returned a 400 status code"""

    def __init__(self, message, response=None) -> None:
        super().__init__(message, response)


class MbrAPIConflictError(MbrAPIError):
    """The Mein Bildungsraum API returned a 409 status code"""

    def __init__(self, message, response=None) -> None:
        super().__init__(message, response)
