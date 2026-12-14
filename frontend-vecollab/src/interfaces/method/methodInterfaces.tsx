import { BackendPostAuthor } from '@/interfaces/api/apiInterfaces';

export interface Method {
    _id: string;
    title: string;
    alternative_title: string;
    author: string;
    language: string;
    thumbnail: string;
    course_type: string[];
    social_form: string[];
    phase: string[];
    sub_phase: string[];
    material: string[];
    room_spec: string[];
    participants_min?: number;
    participants_max?: number;
    participants_comment: string;
    time_min?: number;
    time_max?: number;
    time_comment: string;
    proceeding: string;
    phase_proceeding?: string;
    experiences: string;
    result: string;
    seating: string;
    tips: string;
    variations: string;
    examples: string;
    citations: string;
    links: string;
    visualization: string;
    /** number of votes of the users */
    vote_count: number;
    /** average stars (1-5) of the votes, null if there are none */
    average_stars: number | null;
}

/** the summary of the votes on a method, which changes whenever a user votes */
export type MethodVoteSummary = Pick<Method, 'vote_count' | 'average_stars'>;

/** a vote of a user on a method (GET /methods/<id>/votes) */
export interface MethodVote {
    /** null if the vote is anonymous and not your own */
    username: string | null;
    /** profile snippet of the user, null if the username is hidden or there is no profile */
    author: BackendPostAuthor | null;
    /** 1-5 */
    stars: number;
    comment: string | null;
    /** others don't get to see the username */
    anonymous: boolean;
    created_at: string;
    updated_at: string;
}
