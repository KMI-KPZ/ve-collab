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
