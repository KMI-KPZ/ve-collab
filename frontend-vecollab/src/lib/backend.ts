import {
    BackendChatFile,
    BackendChatFileLimits,
    BackendChatMessage,
    BackendChatRoomFile,
    BackendChatroomSnippet,
    BackendFileShareStorage,
    BackendPost,
    BackendFileNode,
    BackendFileSearchResult,
    BackendFileShareLimits,
    BackendFolderListing,
    BackendFolderTreeNode,
    BackendGroup,
    BackendGroupACLEntry,
    BackendUserSnippet,
    BackendUser,
    BackendProfile,
    BackendUserACLEntry,
    BackendUser25,
    Report,
    MaintenanceBanner,
} from '@/interfaces/api/apiInterfaces';
import { Notification } from '@/interfaces/socketio';
import { IPlan, PlanPreview } from '@/interfaces/planner/plannerInterfaces';
import { signIn, useSession } from 'next-auth/react';
import useSWR, { KeyedMutator } from 'swr';
import {
    IMaterialNode,
    INode,
    INodeWithLections,
    ISearchMaterial,
    ISearchMaterialWP,
    ITopLevelNode,
} from '@/interfaces/material/materialInterfaces';
import { IplansFilter } from '@/pages/plans';
import { TeacherProfileAssessment } from '@/interfaces/profile/profileInterfaces';
import { Method, MethodVote } from '@/interfaces/method/methodInterfaces';

if (!process.env.NEXT_PUBLIC_BACKEND_BASE_URL) {
    throw new Error(`
      Please provide a valid NEXT_PUBLIC_BACKEND_BASE_URL in .env.local .
    `);
}
let BACKEND_BASE_URL = process.env.NEXT_PUBLIC_BACKEND_BASE_URL;

const swrConfig = {
    revalidateOnFocus: false,
};

interface APIErrorResponse {
    success: boolean;
    reason: string;
    [x: string]: any;
}

class APIError extends Error {
    apiResponse: APIErrorResponse;
    constructor(message: string, apiResponse: APIErrorResponse) {
        super(message);
        this.apiResponse = apiResponse;
    }
}

// SWR fetcher for get requests
const GETfetcher = (relativeUrl: string, accessToken?: string, autoResignin: boolean = true) =>
    fetch(BACKEND_BASE_URL + relativeUrl, {
        headers: accessToken ? { Authorization: 'Bearer ' + accessToken } : {},
    }).then(async (res) => {
        if (res.status === 401 && autoResignin) {
            console.log('forced new signIn by api call');
            return signIn('keycloak');
        } else if (res.status > 299) {
            throw new APIError('Error from Backend', await res.json());
        }
        return res.json();
    });

const GETfetcherBlob = (relativeUrl: string, accessToken?: string, autoResignin: boolean = true) =>
    fetch(BACKEND_BASE_URL + relativeUrl, {
        headers: accessToken ? { Authorization: 'Bearer ' + accessToken } : {},
    }).then(async (res) => {
        if (res.status === 401 && autoResignin) {
            console.log('forced new signIn by api call');
            return signIn('keycloak');
        } else if (res.status > 299) {
            throw new APIError('Error from Backend', await res.json());
        }
        return res.blob();
    });

const POSTfetcher = (
    relativeUrl: string,
    data?: Record<string, any>,
    accessToken?: string,
    autoResignin: boolean = true
) =>
    fetchPOST(relativeUrl, data, accessToken).then((res) => {
        if (res.status === 401 && autoResignin) {
            console.log('forced new signIn by api call');
            signIn('keycloak');
        } else if (res.status > 299) {
            throw new APIError('Error from Backend', res);
        }
        return res;
    });

// TODO duplication of useIsAdminCheck()
export function useIsGlobalAdmin(accessToken: string): boolean {
    const { data } = useSWR(
        accessToken ? [`/admin_check`, accessToken] : null,
        ([url, token]) => GETfetcher(url, token),
        Object.assign({}, swrConfig, { revalidateOnFocus: true })
    );

    return data?.is_admin || false;
}

export function useGetProfileSnippets(
    usernames: string[],
    accessToken: string
): {
    data: BackendUserSnippet[];
    isLoading: boolean;
    error: any;
    mutate: KeyedMutator<any>;
} {
    const { data, error, isLoading, mutate } = useSWR(
        usernames ? ['/profile_snippets', accessToken] : null,
        ([url, token]) => POSTfetcher(url, { usernames: usernames ? usernames : '' }, token),
        swrConfig
    );

    return {
        data: isLoading || error || !usernames ? [] : data.user_snippets,
        isLoading,
        error,
        mutate,
    };
}

export function useGetProfile(
    user: string,
    accessToken: string
): {
    data: BackendUser25; // TODO may fix in backend
    isLoading: boolean;
    error: any;
    mutate: KeyedMutator<any>;
} {
    const { data, error, isLoading, mutate } = useSWR(
        accessToken ? [`/profileinformation?username=${user}`, accessToken] : null,
        ([url, token]) => GETfetcher(url, token),
        swrConfig
    );

    return {
        data: isLoading || error ? {} : data,
        isLoading,
        error,
        mutate,
    };
}

export function useGetOwnProfile(accessToken: string): {
    data: BackendUser;
    isLoading: boolean;
    error: any;
    mutate: KeyedMutator<any>;
} {
    const { data, error, isLoading, mutate } = useSWR(
        accessToken ? [`/profileinformation`, accessToken] : null,
        ([url, token]) => GETfetcher(url, token),
        swrConfig
    );

    return {
        data: isLoading || error ? {} : data,
        isLoading,
        error,
        mutate,
    };
}

/**
 * the teacher profile self-assessment of the current user, null while loading,
 * without an access token or if the user has not made it yet
 */
export function useGetTeacherProfileAssessment(accessToken: string): {
    data: TeacherProfileAssessment | null;
    isLoading: boolean;
    error: any;
    mutate: KeyedMutator<any>;
} {
    const { data, error, isLoading, mutate } = useSWR(
        accessToken ? ['/teacher_profile_assessment', accessToken] : null,
        ([url, token]) => GETfetcher(url, token),
        swrConfig
    );

    return {
        data: isLoading || error ? null : data?.assessment ?? null,
        isLoading,
        error,
        mutate,
    };
}

export function useGetUsers(accessToken?: string): {
    data: { [username: string]: BackendUserSnippet };
    isLoading: boolean;
    error: any;
    mutate: KeyedMutator<any>;
} {
    const { data, error, isLoading, mutate } = useSWR(
        accessToken ? [`/users/list`, accessToken] : null,
        ([url, token]) => GETfetcher(url, token),
        swrConfig
    );

    return {
        data: isLoading || error || data,
        isLoading,
        error,
        mutate,
    };
}

export function useGetAvailablePlans({
    goodPracticeOnly,
    owner = 'all',
    searchQuery = '',
    limit = 10,
    offset = 0,
    sortBy = 'last_modified',
    order = 'ASC',
}: IplansFilter): {
    data: IPlan[];
    isLoading: boolean;
    error: any;
    mutate: KeyedMutator<any>;
} {
    const { data: session } = useSession();
    const params: { [key: string]: any } = {
        // filter_gp: true,
        filter_access: owner,
        query: searchQuery,
        limit,
        offset,
        sort_by: sortBy,
        order: order == 'ASC' ? -1 : 1,
    };
    if (goodPracticeOnly) {
        // hotfix while backend does not work with filter_gp = false
        params['filter_gp'] = true;
    }
    const { data, error, isLoading, mutate } = useSWR(
        [
            `/planner/get_available?${Object.keys(params)
                .map((a) => `${a}=${params[a]}&`)
                .join('')}`,
            session?.accessToken,
        ],
        ([url, token]) => GETfetcher(url, token),
        swrConfig
    );

    return {
        data: !data || isLoading || error ? [] : data.plans,
        isLoading,
        error,
        mutate,
    };
}

export function useGetPlanById(
    planId: string,
    shouldFetch: boolean = true
): {
    data: IPlan;
    isLoading: boolean;
    error: APIError;
    mutate: KeyedMutator<any>;
} {
    const { data: session } = useSession();
    const { data, error, isLoading, mutate } = useSWR(
        shouldFetch ? [`/planner/get?_id=${planId}`, session?.accessToken] : null,
        ([url, token]) => GETfetcher(url, token, shouldFetch),
        swrConfig
    );

    return {
        data: !shouldFetch ? {} : isLoading || error ? {} : data.plan,
        isLoading,
        error,
        mutate,
    };
}

export function useGetPlanAsScormById(
    planId: string,
    shouldFetch: boolean = true
): {
    data: any;
    isLoading: boolean;
    error: APIError;
    mutate: KeyedMutator<any>;
} {
    const { data: session } = useSession();
    const { data, error, isLoading, mutate } = useSWR(
        shouldFetch ? [`/planner/get_scorm_zip?_id=${planId}`, session?.accessToken] : null,
        ([url, token]) => GETfetcherBlob(url, token, shouldFetch),
        swrConfig
    );

    return {
        data: !shouldFetch ? {} : isLoading || error ? {} : data,
        isLoading,
        error,
        mutate,
    };
}

export function useGetPublicPlansUser(
    accessToken: string,
    username: string
): {
    data: PlanPreview[]; // TODO backend currently gives all plan data which we may never need?!?
    isLoading: boolean;
    error: any;
    mutate: KeyedMutator<any>;
} {
    const { data, error, isLoading, mutate } = useSWR(
        [`/planner/get_public_of_user?username=${username}`, accessToken],
        ([url, token]) => GETfetcher(url, token),
        swrConfig
    );

    return {
        data:
            isLoading || error
                ? []
                : data.plans.map((plan: any) => ({
                      _id: plan._id,
                      name: plan.name,
                      creation_timestamp: plan.creation_timestamp,
                      last_modified: plan.last_modified,
                      progress: plan.progress,
                      is_good_practise: plan.is_good_practise,
                  })),
        isLoading,
        error,
        mutate,
    };
}

export function useGetAllPlans(accessToken: string): {
    data: IPlan[];
    isLoading: boolean;
    error: any;
    mutate: KeyedMutator<any>;
} {
    const { data, error, isLoading, mutate } = useSWR(
        ['/planner/get_all', accessToken],
        ([url, token]) => GETfetcher(url, token),
        swrConfig
    );

    return {
        data: isLoading || error ? [] : data.plans,
        isLoading,
        error,
        mutate,
    };
}

export function useGetMatching(
    shouldFetch: boolean,
    filter: { [key: string]: string[] },
    size: number = 10,
    offset: number = 0,
    accessToken: string
): {
    data: BackendUserSnippet[];
    isLoading: boolean;
    error: any;
    mutate: KeyedMutator<any>;
} {
    const url_prep_filter = Object.keys(filter).length
        ? Object.keys(filter).map((f) => `&${f}=${filter[f].length ? filter[f].join(',') : ''}`)
        : [];

    const { data, error, isLoading, mutate } = useSWR(
        shouldFetch
            ? [`/matching?size=${size}&offset=${offset}${url_prep_filter.join('')}`, accessToken]
            : null,
        ([url, token]) => GETfetcher(url, token),
        swrConfig
    );

    return {
        data: !shouldFetch
            ? []
            : isLoading || error
            ? []
            : data.matching_hits.sort((a: any, b: any) => b.score - a.score),
        isLoading,
        error,
        mutate,
    };
}

export function useGetExcludedFromMatching(accessToken: string): {
    data: boolean;
    isLoading: boolean;
    error: any;
    mutate: KeyedMutator<any>;
} {
    const { data, isLoading, error, mutate } = useSWR(
        accessToken ? ['/matching_exclusion_info', accessToken] : null,
        ([url, token]) => GETfetcher(url, token),
        swrConfig
    );

    return {
        data: isLoading || error ? false : data?.excluded_from_matching,
        isLoading,
        error,
        mutate,
    };
}

export function useGetNotifications(accessToken: string): {
    data: Notification[];
    isLoading: boolean;
    error: any;
    mutate: KeyedMutator<any>;
} {
    const { data, error, isLoading, mutate } = useSWR(
        ['/notifications', accessToken],
        ([url, token]) => GETfetcher(url, token),
        Object.assign({}, swrConfig, { revalidateOnFocus: true })
    );
    return {
        data:
            isLoading || error
                ? []
                : data.notifications.sort((a: Notification, b: Notification) => {
                      return a.creation_timestamp < b.creation_timestamp ? 1 : -1;
                  }),
        isLoading,
        error,
        mutate,
    };
}

export function useGetChatrooms(accessToken: string): {
    data: BackendChatroomSnippet[];
    isLoading: boolean;
    error: any;
    mutate: KeyedMutator<any>;
} {
    const { data, error, isLoading, mutate } = useSWR(
        ['/chatroom/get_mine', accessToken],
        ([url, token]) => GETfetcher(url, token),
        swrConfig
    );
    return {
        data: !data || isLoading || error ? [] : data.rooms,
        isLoading,
        error,
        mutate,
    };
}

export function useSearchChatMessages(
    accessToken: string,
    roomId: string,
    query: string
): {
    data: BackendChatMessage[];
    isLoading: boolean;
    error: any;
} {
    const { data, error, isLoading } = useSWR(
        query.trim() !== ''
            ? [
                  `/chatroom/search_messages?room_id=${roomId}&query=${encodeURIComponent(
                      query.trim()
                  )}`,
                  accessToken,
              ]
            : null,
        ([url, token]) => GETfetcher(url, token),
        Object.assign({}, swrConfig, { keepPreviousData: true })
    );
    return {
        data: !data || error ? [] : data.messages,
        isLoading,
        error,
    };
}

export function useGetChatroomFiles(
    accessToken: string,
    roomId: string
): {
    data: BackendChatRoomFile[];
    storage: BackendFileShareStorage | null;
    isLoading: boolean;
    error: any;
    mutate: KeyedMutator<any>;
} {
    const { data, error, isLoading, mutate } = useSWR(
        [`/chatroom/get_files?room_id=${roomId}`, accessToken],
        ([url, token]) => GETfetcher(url, token),
        swrConfig
    );
    return {
        data: !data || isLoading || error ? [] : data.files,
        storage: !data || isLoading || error ? null : data.storage,
        isLoading,
        error,
        mutate,
    };
}

export function useGetChatFileLimits(accessToken: string): {
    data: BackendChatFileLimits | null;
} {
    const { data, error, isLoading } = useSWR(
        accessToken ? ['/chatroom/file_limits', accessToken] : null,
        ([url, token]) => GETfetcher(url, token),
        swrConfig
    );
    return { data: !data || isLoading || error ? null : data.limits };
}

export function useGetChatroomHistory(
    accessToken: string,
    chatroomId: string
): {
    data: BackendChatMessage[];
    isLoading: boolean;
    error: any;
    mutate: KeyedMutator<any>;
} {
    const { data, error, isLoading, mutate } = useSWR(
        [`/chatroom/get_messages?room_id=${chatroomId}`, accessToken],
        ([url, token]) => GETfetcher(url, token),
        Object.assign({}, swrConfig, { revalidateOnFocus: true })
    );
    return {
        data: isLoading || error ? [] : data.messages,
        isLoading,
        error,
        mutate,
    };
}

// TODO ducplication of isGlobalAdmin()?
export function useGetCheckAdminUser(accessToken: string): {
    data: boolean;
    isLoading: boolean;
    error: any;
    mutate: KeyedMutator<any>;
} {
    const { data, error, isLoading, mutate } = useSWR(
        ['/admin_check', accessToken],
        ([url, token]) => GETfetcher(url, token),
        Object.assign({}, swrConfig, { revalidateOnFocus: true })
    );
    return {
        data: isLoading || error ? false : data.is_admin,
        isLoading,
        error,
        mutate,
    };
}

export function useGetGroup(
    accessToken: string,
    groupId?: string
): {
    data: BackendGroup;
    isLoading: boolean;
    error: any;
    mutate: KeyedMutator<any>;
} {
    const { data, error, isLoading, mutate } = useSWR(
        groupId ? [`/spaceadministration/info?id=${groupId}`, accessToken] : null,
        ([url, token]) => GETfetcher(url, token),
        swrConfig
    );
    return {
        data: isLoading || error || !groupId ? null : data.space,
        isLoading,
        error,
        mutate,
    };
}

export function useGetAllGroups(accessToken: string): {
    data: BackendGroup[];
    isLoading: boolean;
    error: any;
    mutate: KeyedMutator<any>;
} {
    const { data, error, isLoading, mutate } = useSWR(
        ['/spaceadministration/list', accessToken],
        ([url, token]) => GETfetcher(url, token),
        swrConfig
    );
    return {
        data: isLoading || error ? [] : data.spaces,
        isLoading,
        error,
        mutate,
    };
}

export function useGetMyGroups(accessToken: string): {
    data: BackendGroup[];
    isLoading: boolean;
    error: any;
    mutate: KeyedMutator<any>;
} {
    const { data, error, isLoading, mutate } = useSWR(
        ['/spaceadministration/my', accessToken],
        ([url, token]) => GETfetcher(url, token),
        swrConfig
    );
    return {
        data: isLoading || error ? [] : data.spaces,
        isLoading,
        error,
        mutate,
    };
}

export function useGetMyGroupInvites(accessToken: string): {
    data: BackendGroup[];
    isLoading: boolean;
    error: any;
    mutate: KeyedMutator<any>;
} {
    const { data, error, isLoading, mutate } = useSWR(
        ['/spaceadministration/pending_invites', accessToken],
        ([url, token]) => GETfetcher(url, token),
        swrConfig
    );
    return {
        data: isLoading || error ? [] : data.pending_invites,
        isLoading,
        error,
        mutate,
    };
}

export function useGetMyGroupRequests(accessToken: string): {
    data: BackendGroup[];
    isLoading: boolean;
    error: any;
    mutate: KeyedMutator<any>;
} {
    const { data, error, isLoading, mutate } = useSWR(
        ['/spaceadministration/pending_requests', accessToken],
        ([url, token]) => GETfetcher(url, token),
        swrConfig
    );
    return {
        data: isLoading || error ? [] : data.pending_requests,
        isLoading,
        error,
        mutate,
    };
}

export function useGetMyGroupACLEntry(
    accessToken: string,
    groupId?: string
): {
    data: BackendGroupACLEntry;
    isLoading: boolean;
    error: any;
    mutate: KeyedMutator<any>;
} {
    const { data, error, isLoading, mutate } = useSWR(
        groupId ? [`/space_acl/get?space=${groupId}`, accessToken] : null,
        ([url, token]) => GETfetcher(url, token),
        swrConfig
    );
    return {
        data: isLoading || error || !groupId ? null : data.acl_entry,
        isLoading,
        error,
        mutate,
    };
}

/**
 * list the contents of a folder of a group's file share
 * (folderId undefined/null means the root folder)
 */
export function useGetGroupFolder(
    accessToken: string,
    groupId?: string,
    folderId?: string | null
): {
    data: BackendFolderListing | null;
    isLoading: boolean;
    error: any;
    mutate: KeyedMutator<any>;
} {
    const { data, error, isLoading, mutate } = useSWR(
        groupId
            ? [
                  `/space_files/list?id=${groupId}${folderId ? `&folder=${folderId}` : ''}`,
                  accessToken,
              ]
            : null,
        ([url, token]) => GETfetcher(url, token),
        Object.assign({}, swrConfig, { keepPreviousData: true })
    );
    return {
        data: isLoading || error || !groupId ? null : data,
        isLoading,
        error,
        mutate,
    };
}

/**
 * the complete folder tree (folders only) of a group's file share
 */
export function useGetGroupFolderTree(
    accessToken: string,
    groupId?: string
): {
    data: BackendFolderTreeNode[];
    isLoading: boolean;
    error: any;
    mutate: KeyedMutator<any>;
} {
    const { data, error, isLoading, mutate } = useSWR(
        groupId ? [`/space_files/tree?id=${groupId}`, accessToken] : null,
        ([url, token]) => GETfetcher(url, token),
        swrConfig
    );
    return {
        data: isLoading || error || !groupId ? [] : data.tree,
        isLoading,
        error,
        mutate,
    };
}

/**
 * search files and folders of a group's file share by name.
 * An empty query disables the request.
 */
export function useSearchGroupFiles(
    accessToken: string,
    groupId?: string,
    query?: string
): {
    data: BackendFileSearchResult[];
    isLoading: boolean;
    error: any;
    mutate: KeyedMutator<any>;
} {
    const { data, error, isLoading, mutate } = useSWR(
        groupId && query && query.trim() !== ''
            ? [
                  `/space_files/search?id=${groupId}&query=${encodeURIComponent(query.trim())}`,
                  accessToken,
              ]
            : null,
        ([url, token]) => GETfetcher(url, token),
        Object.assign({}, swrConfig, { keepPreviousData: true })
    );
    return {
        data: isLoading || error || !groupId || !query ? [] : data.results,
        isLoading,
        error,
        mutate,
    };
}

/**
 * the boundaries of the file share (max file size, depth, ...) as configured in the backend
 */
export function useGetFileShareLimits(accessToken: string): {
    data: BackendFileShareLimits | null;
    isLoading: boolean;
    error: any;
} {
    const { data, error, isLoading } = useSWR(
        accessToken ? ['/space_files/limits', accessToken] : null,
        ([url, token]) => GETfetcher(url, token),
        swrConfig
    );
    return {
        data: isLoading || error ? null : data.limits,
        isLoading,
        error,
    };
}

/**
 * upload files into a folder of a group's file share. Resolves with the parsed json
 * response of the backend (success or error), rejects only on network errors.
 */
export function uploadGroupFiles(
    groupId: string,
    files: File[],
    parentId: string | null,
    accessToken: string,
    onProgress?: (fraction: number) => void
): Promise<{ success: boolean; reason?: string; files?: BackendFileNode[] }> {
    const body = new FormData();
    files.forEach((file) => body.append('file', file, file.name));
    if (parentId) body.append('parent', parentId);

    return postMultipart(`/space_files/upload?id=${groupId}`, body, accessToken, onProgress);
}

/**
 * send files with an optional text as a message to a chat room. Resolves with the
 * parsed json response of the backend (success or error), rejects only on network errors.
 * The message itself arrives like any other message via the socket.
 */
export function uploadChatFiles(
    roomId: string,
    files: File[],
    message: string,
    accessToken: string,
    onProgress?: (fraction: number) => void
): Promise<{ success: boolean; reason?: string; files?: BackendChatFile[] }> {
    const body = new FormData();
    files.forEach((file) => body.append('file', file, file.name));
    if (message) body.append('message', message);

    return postMultipart(`/chatroom/upload?room_id=${roomId}`, body, accessToken, onProgress);
}

/**
 * POST multipart form data. Uses XHR instead of fetch to be able to report the upload
 * progress. Resolves with the parsed json response of the backend (success or error),
 * rejects only on network errors.
 */
function postMultipart(
    relativeUrl: string,
    body: FormData,
    accessToken: string,
    onProgress?: (fraction: number) => void
): Promise<any> {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', `${BACKEND_BASE_URL}${relativeUrl}`);
        xhr.setRequestHeader('Authorization', 'Bearer ' + accessToken);
        xhr.upload.onprogress = (event) => {
            if (onProgress && event.lengthComputable) {
                onProgress(event.loaded / event.total);
            }
        };
        xhr.onload = () => {
            if (xhr.status === 401) {
                console.log('forced new signIn by api call');
                signIn('keycloak');
            }
            try {
                resolve(JSON.parse(xhr.responseText));
            } catch (e) {
                resolve({ success: false, reason: 'invalid_response' });
            }
        };
        xhr.onerror = () => reject(new Error('network error'));
        xhr.send(body);
    });
}

/**
 * fetch a file from the backend with the necessary authorization header,
 * returning the response so callers can decide between blob() and text()
 */
export async function fetchAuthenticatedFile(
    relativeUrl: string,
    accessToken?: string
): Promise<Response> {
    const headers: { Authorization?: string } = {};
    if (accessToken) {
        headers['Authorization'] = 'Bearer ' + accessToken;
    }
    const response = await fetch(BACKEND_BASE_URL + relativeUrl, { headers });
    if (response.status === 401) {
        console.log('forced new signIn by api call');
        signIn('keycloak');
    }
    return response;
}

/**
 * download a file from the backend (gridfs) and let the browser save it under the
 * given name. Returns the http status, i.e. 200 on success
 */
export async function downloadAuthenticatedFile(
    fileId: string,
    name: string,
    accessToken?: string
): Promise<number> {
    const response = await fetchAuthenticatedFile(`/uploads/${fileId}`, accessToken);
    if (!response.ok) return response.status;

    const href = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = href;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
    return response.status;
}

export function useGetMyACL(accessToken: string): {
    data: BackendUserACLEntry;
    isLoading: boolean;
    error: any;
    mutate: KeyedMutator<any>;
} {
    const { data, error, isLoading, mutate } = useSWR(
        [`/global_acl/get`, accessToken],
        ([url, token]) => GETfetcher(url, token),
        swrConfig
    );
    return {
        data: isLoading || error || data.acl_entry,
        isLoading,
        error,
        mutate,
    };
}

export function useGetTimeline(
    accessToken: string,
    toDate?: string,
    limit?: number,
    group?: string,
    user?: string,
    adminDashboard?: boolean
): {
    data: BackendPost[];
    isLoading: boolean;
    error: any;
    mutate: KeyedMutator<any>;
} {
    let endpointUrl = '/timeline';
    if (group) {
        endpointUrl += `/space/${group}`;
    } else if (user) {
        endpointUrl += `/user/${user}`;
    } else if (adminDashboard) {
        // empty, adminDashboard requests to bare /timeline
    } else {
        endpointUrl += `/you`;
    }
    endpointUrl += `?to=${toDate}&limit=${limit}`;

    const { data, error, isLoading, mutate } = useSWR(
        [endpointUrl, accessToken],
        ([url, token]) => GETfetcher(url, token),
        Object.assign({}, swrConfig, { revalidateOnFocus: true })
    );

    return {
        data: !data || isLoading || error ? [] : data.posts,
        isLoading,
        error,
        mutate,
    };
}

export function useGetPinnedPosts(
    accessToken: string,
    group: string,
    limit?: number
): {
    data: BackendPost[];
    isLoading: boolean;
    error: any;
    mutate: KeyedMutator<any>;
} {
    const { data, error, isLoading, mutate } = useSWR(
        group ? [`/timeline/space/${group}?limit=${limit || 3}`, accessToken] : null,
        ([url, token]) => GETfetcher(url, token),
        swrConfig
    );

    return {
        data: isLoading || error || !group ? [] : data.pinned_posts,
        isLoading,
        error,
        mutate,
    };
}

export function useGetPost(
    accessToken: string,
    post_id: string
): {
    data: BackendPost;
    isLoading: boolean;
    error: any;
    mutate: KeyedMutator<any>;
} {
    const { data, error, isLoading, mutate } = useSWR(
        post_id ? [`/posts?post_id=${post_id}`, accessToken] : null,
        ([url, token]) => GETfetcher(url, token),
        swrConfig
    );

    return {
        data: isLoading || error || !post_id ? '' : data.post,
        isLoading,
        error,
        mutate,
    };
}

export function useGetSearchResults(
    search: string,
    filterBy?: string[]
): {
    data: {
        posts: BackendPost[];
        spaces: BackendGroup[];
        users: BackendProfile[];
        plans: PlanPreview[];
    };
    isLoading: boolean;
    error: APIError;
    mutate: KeyedMutator<any>;
} {
    const { data: session } = useSession();
    const defaultFilter = ['posts', 'users', 'spaces', 'plans'];
    filterBy =
        filterBy && filterBy.every((f) => defaultFilter.includes(f)) ? filterBy : defaultFilter;
    const filter = filterBy.reduce((acc, cur) => `${acc}${cur}=true&`, '');
    const { data, error, isLoading, mutate } = useSWR(
        search ? [`/search?query=${search}&${filter}`, session?.accessToken] : null,
        ([url, token]) => GETfetcher(url, token),
        swrConfig
    );

    return {
        data: isLoading || !data || error ? { posts: [], spaces: [], users: [], plans: [] } : data,
        isLoading,
        error,
        mutate,
    };
}

export function useGetSearchLearningModuls(search: string): {
    data: ISearchMaterial[];
    isLoading: boolean;
    error: APIError;
    mutate: KeyedMutator<any>;
} {
    const fetcher = (url: string) =>
        fetch(url)
            .then((res: any) => {
                return res.json();
            })
            .then(async (result: ISearchMaterialWP[]) => {
                let modulesEnabled: ISearchMaterial[] = [];
                const taxonomy = await fetchTaxonomy();

                await Promise.all(
                    result.map(async (resultModule) => {
                        const moduleInTaxonomy = taxonomy.find(
                            (node) => node.data?.url == resultModule.url
                        );
                        if (moduleInTaxonomy !== undefined) {
                            const path = await getMaterialNodePath(moduleInTaxonomy.id);

                            modulesEnabled.push({
                                id: moduleInTaxonomy.id,
                                text: moduleInTaxonomy.text,
                                section: path.category,
                                cluster: path.bubble,
                            });
                        }
                    })
                );

                return modulesEnabled;
            })
            .catch((e) => e);

    const { data, error, isLoading, mutate } = useSWR(
        search ? `${process.env.MATERIAL_BASE_URL}wp-json/wp/v2/search?search=${search}` : null,
        fetcher
    );

    return {
        data: isLoading || !data || error ? [] : data,
        isLoading,
        error,
        mutate,
    };
}

export function useGetOpenReports(accessToken: string): {
    data: Report[];
    isLoading: boolean;
    error: any;
    mutate: KeyedMutator<any>;
} {
    const { data, error, isLoading, mutate } = useSWR(
        ['/report/get_open', accessToken],
        ([url, token]) => GETfetcher(url, token),
        swrConfig
    );

    return {
        data: isLoading || error ? [] : data.reports,
        isLoading,
        error,
        mutate,
    };
}

export function useGetMaintenanceBanner(): {
    data: MaintenanceBanner;
    isLoading: boolean;
    error: any;
    mutate: KeyedMutator<any>;
} {
    const { data, error, isLoading, mutate } = useSWR(
        ['/maintenance_banner'],
        ([url]) => GETfetcher(url, '', false),
        swrConfig
    );

    return {
        data: isLoading || error ? { enabled: false } : data.banner,
        isLoading,
        error,
        mutate,
    };
}

export async function fetchGET(relativeUrl: string, accessToken?: string) {
    const headers: { Authorization?: string } = {};

    if (accessToken) {
        headers['Authorization'] = 'Bearer ' + accessToken;
    }

    try {
        let backendResponse = await fetch(BACKEND_BASE_URL + relativeUrl, {
            headers: headers,
        });
        if (backendResponse.status === 401) {
            console.log('forced new signIn by api call');
            signIn('keycloak');
        }
        return await backendResponse.json();
    } catch (e) {
        console.log('network error, probably backend down');
        return {};
    }
}

export async function fetchPOST(
    relativeUrl: string,
    payload?: Record<string, any>,
    accessToken?: string,
    asFormData: boolean = false
) {
    const headers: { Authorization?: string } = {};
    if (accessToken) {
        headers['Authorization'] = 'Bearer ' + accessToken;
    }

    function getFormData(payload: any) {
        const formData = new FormData();
        Object.keys(payload).forEach((key) => formData.append(key, payload[key]));
        return formData;
    }

    try {
        let backendResponse = await fetch(BACKEND_BASE_URL + relativeUrl, {
            method: 'POST',
            headers,
            body: asFormData ? getFormData(payload) : JSON.stringify(payload),
        });
        if (backendResponse.status === 401) {
            console.log('forced new signIn by api call');
            signIn('keycloak');
        }
        return await backendResponse.json();
    } catch (e) {
        console.log(e);
        return {};
    }
}

export async function fetchDELETE(
    relativeUrl: string,
    payload?: Record<string, any>,
    accessToken?: string
) {
    const headers: { Authorization?: string } = {};

    if (accessToken) {
        headers['Authorization'] = 'Bearer ' + accessToken;
    }

    try {
        let backendResponse = await fetch(BACKEND_BASE_URL + relativeUrl, {
            method: 'DELETE',
            headers: headers,
            body: JSON.stringify(payload),
        });
        if (backendResponse.status === 401) {
            console.log('forced new signIn by api call');
            signIn('keycloak');
        }
        return await backendResponse.json();
    } catch (e) {
        console.log('network error, probably backend down');
        return {};
    }
}

export async function fetchImage(relativeUrl: string, accessToken?: string): Promise<Blob> {
    const headers: { Authorization?: string } = {};

    if (accessToken) {
        headers['Authorization'] = 'Bearer ' + accessToken;
    }

    try {
        let backendResponse = await fetch(BACKEND_BASE_URL + relativeUrl, {
            headers: headers,
        });
        if (backendResponse.status === 401) {
            console.log('forced new signIn by api call');
            signIn('keycloak');
        }
        return backendResponse.blob();
    } catch (e) {
        console.log('network error, probably backend down');
        return new Blob();
    }
}

export async function fetchTaxonomy(): Promise<INode[]> {
    const data = await GETfetcher('/material_taxonomy', '', false);
    return data.taxonomy;
}

/** all methods, sorted by title */
export async function fetchMethods(): Promise<Method[]> {
    const data = await GETfetcher('/methods', '', false);
    return data.methods;
}

/** the votes on a method */
export function useGetMethodVotes(
    methodId: string,
    accessToken?: string
): {
    data: MethodVote[];
    isLoading: boolean;
    error: any;
    mutate: KeyedMutator<any>;
} {
    const { data, error, isLoading, mutate } = useSWR(
        accessToken ? [`/methods/${methodId}/votes`, accessToken] : null,
        ([url, token]) => GETfetcher(url, token),
        swrConfig
    );

    return {
        data: isLoading || error ? [] : data?.votes ?? [],
        isLoading,
        error,
        mutate,
    };
}

export async function getTopLevelNodes(tax?: INode[]): Promise<ITopLevelNode[]> {
    const taxonomy = tax || (await fetchTaxonomy());
    return taxonomy.filter((node: any) => node.parent === 0) as ITopLevelNode[];
}

export async function getNodeByText(nodeText: string, tax?: INode[]): Promise<INode> {
    const taxonomy = tax || (await fetchTaxonomy());
    return taxonomy.find((node: any) => node.text === nodeText) as INode;
}

export async function getNodeById(nodeId: number, tax?: INode[]): Promise<INode> {
    const taxonomy = tax || (await fetchTaxonomy());
    return taxonomy.find((node: any) => node.id === nodeId) as INode;
}

export async function getChildrenOfNode(nodeId: number, tax?: INode[]): Promise<INode[]> {
    const taxonomy = tax || (await fetchTaxonomy());
    return taxonomy.filter((node: any) => node.parent === nodeId);
}

export async function getChildrenOfNodeByText(nodeText: string, tax?: INode[]): Promise<INode[]> {
    const taxonomy = tax || (await fetchTaxonomy());
    const nodeId = taxonomy.find((node: INode) => node.text === nodeText)?.id;
    return taxonomy.filter((node: INode) => node.parent === nodeId) as INode[];
}

export async function getSiblingsOfNodeByText(nodeText: string, tax?: INode[]): Promise<INode[]> {
    const taxonomy = tax || (await fetchTaxonomy());
    const node = taxonomy.find((node: INode) => node.text === nodeText);
    return node ? taxonomy.filter((a: any) => a.parent === node.parent) : [];
}

export async function getMaterialNodesOfNodeByText(
    nodeText: string,
    tax?: INode[]
): Promise<IMaterialNode[]> {
    const taxonomy = tax || (await fetchTaxonomy());
    const nodeId = taxonomy.find((node: INode) => node.text === nodeText)?.id;
    return taxonomy.filter((node: INode) => node.parent === nodeId) as IMaterialNode[];
}

export async function getMaterialNodePath(
    nodeId: number,
    tax?: INode[]
): Promise<{ bubble: ITopLevelNode; category: INode; material: IMaterialNode }> {
    const taxonomy = tax || (await fetchTaxonomy());
    const materialNode = taxonomy.find((node: INode) => node.id === nodeId) as IMaterialNode;
    const categoryNode = taxonomy.find((node: INode) => node.id === materialNode.parent) as INode;
    const bubbleNode = taxonomy.find(
        (node: INode) => node.id === categoryNode.parent
    ) as ITopLevelNode;

    return { bubble: bubbleNode, category: categoryNode, material: materialNode };
}

export async function getNodesOfNodeWithLections(
    node: INode,
    tax?: INode[]
): Promise<undefined | INodeWithLections[]> {
    if (!node) return [] as INodeWithLections[];

    const taxonomy = tax || (await fetchTaxonomy());
    const nodes = taxonomy.filter((n) => n.parent === node.id);

    return nodes.map((n) => {
        const lections = taxonomy.filter((m) => m.parent == n.id);
        return { ...n, lections };
    }) as INodeWithLections[];
}
