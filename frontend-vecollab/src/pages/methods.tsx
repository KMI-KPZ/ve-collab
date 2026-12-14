import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/router';
import { GetServerSidePropsContext, InferGetServerSidePropsType } from 'next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import { MdFilterList, MdSearch } from 'react-icons/md';
import { Method, MethodVoteSummary } from '@/interfaces/method/methodInterfaces';
import MethodSidebar, {
    MethodFilters,
    TEACHER_PROFILE_DIMENSIONS,
    TEACHER_PROFILE_LEVELS,
    TeacherProfileDimension,
} from '@/components/methods/MethodSidebar';
import MethodList from '@/components/methods/MethodList';
import MethodDetail from '@/components/methods/MethodDetail';
import CustomHead from '@/components/metaData/CustomHead';
import { useSession } from 'next-auth/react';
import { fetchMethods, useGetTeacherProfileAssessment } from '@/lib/backend';
import { getTeacherProfileScores } from '@/components/methods/teacherProfileAssessment';

// allowing the highest level means no restriction
const highestTeacherProfileLevel = TEACHER_PROFILE_LEVELS.length - 1;

const defaultFilters: MethodFilters = {
    searchQuery: '',
    courseTypes: [],
    socialForms: [],
    phases: [],
    subPhases: [],
    teacherProfileLevels: {
        'Digitale Lehre': highestTeacherProfileLevel,
        'IT Kompetenz': highestTeacherProfileLevel,
        'Kommunikation / Kollaboration': highestTeacherProfileLevel,
    },
    materials: [],
    roomSpecs: [],
    maxParticipants: 200,
    maxParticipantsActive: false,
    maxTime: 180,
    maxTimeActive: false,
};

/** Extract unique sorted values from an array field across all methods */
function collectUnique(methods: Method[], key: keyof Method): string[] {
    const set = new Set<string>();
    for (const m of methods) {
        const val = m[key];
        if (Array.isArray(val)) {
            for (const v of val) {
                if (v) set.add(v);
            }
        }
    }
    return Array.from(set).sort();
}

/** material entries that encode a teacher profile level instead of an actual material */
function isTeacherProfileMaterial(material: string): boolean {
    return TEACHER_PROFILE_DIMENSIONS.some((dimension) => material.startsWith(`${dimension}:`));
}

/** Index into TEACHER_PROFILE_LEVELS a method requires in a dimension, null if it states none */
function getTeacherProfileLevel(method: Method, dimension: TeacherProfileDimension): number | null {
    for (const material of method.material ?? []) {
        const level = TEACHER_PROFILE_LEVELS.findIndex(
            (l) => material === `${dimension}: ${l.value}`
        );
        if (level !== -1) return level;
    }
    return null;
}

/** Apply all filters to a list of methods */
function applyFilters(methods: Method[], filters: MethodFilters): Method[] {
    return methods.filter((m) => {
        // text search
        if (filters.searchQuery) {
            const q = filters.searchQuery.toLowerCase();
            const titleMatch = m.title?.toLowerCase().includes(q);
            const altMatch = m.alternative_title?.toLowerCase().includes(q);
            if (!titleMatch && !altMatch) return false;
        }

        // checkbox filters: method must have at least one of the selected values
        if (
            filters.courseTypes.length > 0 &&
            !m.course_type?.some((v) => filters.courseTypes.includes(v))
        )
            return false;
        if (
            filters.socialForms.length > 0 &&
            !m.social_form?.some((v) => filters.socialForms.includes(v))
        )
            return false;
        if (filters.phases.length > 0 && !m.phase?.some((v) => filters.phases.includes(v)))
            return false;
        if (
            filters.subPhases.length > 0 &&
            !m.sub_phase?.some((v) => filters.subPhases.includes(v))
        )
            return false;
        if (filters.materials.length > 0 && !m.material?.some((v) => filters.materials.includes(v)))
            return false;

        // teacher profile: a method must not require more than the selected level
        for (const dimension of TEACHER_PROFILE_DIMENSIONS) {
            const level = getTeacherProfileLevel(m, dimension);
            if (level != null && level > filters.teacherProfileLevels[dimension]) return false;
        }
        if (
            filters.roomSpecs.length > 0 &&
            !m.room_spec?.some((v) => filters.roomSpecs.includes(v))
        )
            return false;

        // range filters
        if (filters.maxParticipantsActive && m.participants_min != null) {
            if (m.participants_min > filters.maxParticipants) return false;
        }
        if (filters.maxTimeActive) {
            const effectiveTime = m.time_min ?? m.time_max;
            if (effectiveTime != null && effectiveTime > filters.maxTime) return false;
        }

        return true;
    });
}

export default function Methods({
    allMethods,
}: InferGetServerSidePropsType<typeof getServerSideProps>) {
    const router = useRouter();
    // a method can be preselected via ?method=<id>, e.g. from the dashboard suggestions
    const queryMethodId = typeof router.query.method === 'string' ? router.query.method : null;

    const [filters, setFilters] = useState<MethodFilters>(defaultFilters);
    const [selectedMethodId, setSelectedMethodId] = useState<string | null>(queryMethodId);
    const [sidebarOpen, setSidebarOpen] = useState(false);
    // the methods of the server side props, with their vote summaries updated when the user votes
    const [methods, setMethods] = useState<Method[]>(allMethods);

    useEffect(() => {
        setMethods(allMethods);
    }, [allMethods]);

    // logged in users see the result of their self-assessment on the teacher profile sliders
    const { data: session } = useSession();
    const { data: teacherProfileAssessment } = useGetTeacherProfileAssessment(
        session?.accessToken ?? ''
    );
    const teacherProfileScores = useMemo(
        () =>
            teacherProfileAssessment
                ? getTeacherProfileScores(teacherProfileAssessment.answers)
                : null,
        [teacherProfileAssessment]
    );

    useEffect(() => {
        if (queryMethodId) setSelectedMethodId(queryMethodId);
    }, [queryMethodId]);

    const selectedMethod = useMemo(
        () => methods.find((m) => m._id === selectedMethodId) ?? null,
        [methods, selectedMethodId]
    );

    // Extract available filter options from all methods
    const availableCourseTypes = useMemo(() => collectUnique(methods, 'course_type'), [methods]);
    const availableSocialForms = useMemo(() => collectUnique(methods, 'social_form'), [methods]);
    // teacher profile levels are part of material, but get their own sliders
    const availableMaterials = useMemo(
        () => collectUnique(methods, 'material').filter((v) => !isTeacherProfileMaterial(v)),
        [methods]
    );
    const maxParticipantsRange = useMemo(() => {
        let max = 0;
        for (const m of methods) {
            if (m.participants_max != null && m.participants_max > max) max = m.participants_max;
        }
        return max || 200;
    }, [methods]);
    const maxTimeRange = useMemo(() => {
        let max = 0;
        for (const m of methods) {
            if (m.time_min != null && Number(m.time_min) > max) max = Number(m.time_min);
        }
        return max || 180;
    }, [methods]);

    const filteredMethods = useMemo(() => applyFilters(methods, filters), [methods, filters]);

    const handleSelectMethod = (id: string) => {
        setSelectedMethodId(id);
        setSidebarOpen(false);
    };

    const handleBack = () => {
        setSelectedMethodId(null);
    };

    const handleVoteSummaryChange = (methodId: string, summary: MethodVoteSummary) => {
        setMethods((previous) =>
            previous.map((m) => (m._id === methodId ? { ...m, ...summary } : m))
        );
    };

    return (
        <>
            <CustomHead pageTitle="Methoden" />

            {/* Mobile top bar: search + filter toggle */}
            <div className="md:hidden flex items-center gap-2 p-2 bg-ve-collab-blue-light border-b border-gray-200">
                {!selectedMethodId && (
                    <button
                        onClick={() => setSidebarOpen(!sidebarOpen)}
                        className="flex items-center gap-1 px-3 py-1.5 bg-white border border-gray-300 rounded text-sm cursor-pointer"
                    >
                        <MdFilterList size={18} />
                        Filter
                    </button>
                )}
                <div className="flex-1">
                    <div className="relative">
                        <input
                            type="text"
                            value={filters.searchQuery}
                            onChange={(e) =>
                                setFilters({ ...filters, searchQuery: e.target.value })
                            }
                            placeholder="Methode suchen..."
                            className="w-full border border-gray-300 rounded px-3 py-1.5 pr-8 text-sm"
                        />
                        <MdSearch
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400"
                            size={18}
                        />
                    </div>
                </div>
            </div>

            <div className="flex relative" style={{ height: 'calc(100vh - 120px)' }}>
                {/* === Sidebar === */}
                {/* Desktop: always visible */}
                <div className="hidden md:block w-64 shrink-0 border-r border-gray-200 bg-white">
                    <MethodSidebar
                        filters={filters}
                        onFiltersChange={setFilters}
                        availableCourseTypes={availableCourseTypes}
                        availableSocialForms={availableSocialForms}
                        availableMaterials={availableMaterials}
                        maxParticipantsRange={maxParticipantsRange}
                        maxTimeRange={maxTimeRange}
                        teacherProfileScores={teacherProfileScores}
                    />
                </div>
                {/* Mobile: slide-in overlay */}
                {sidebarOpen && (
                    <>
                        <div
                            className="md:hidden fixed inset-0 bg-black/30 z-20"
                            onClick={() => setSidebarOpen(false)}
                        />
                        <div className="md:hidden fixed left-0 top-0 bottom-0 w-72 bg-white z-30 shadow-lg overflow-hidden">
                            <div className="flex items-center justify-between p-3 border-b border-gray-200">
                                <span className="font-bold text-ve-collab-blue">Filter</span>
                                <button
                                    onClick={() => setSidebarOpen(false)}
                                    className="text-gray-500 hover:text-gray-700 text-xl cursor-pointer"
                                >
                                    ✕
                                </button>
                            </div>
                            <MethodSidebar
                                filters={filters}
                                onFiltersChange={setFilters}
                                availableCourseTypes={availableCourseTypes}
                                availableSocialForms={availableSocialForms}
                                availableMaterials={availableMaterials}
                                maxParticipantsRange={maxParticipantsRange}
                                maxTimeRange={maxTimeRange}
                                teacherProfileScores={teacherProfileScores}
                            />
                        </div>
                    </>
                )}

                <div className="flex-1 flex min-w-0">
                    {/* Method List Column */}
                    {/* Desktop: always visible as left column */}
                    {/* Mobile: visible only when no method is selected */}
                    <div
                        className={`w-full md:w-80 shrink-0 border-r border-gray-200 bg-white flex flex-col ${
                            selectedMethodId ? 'hidden md:flex' : 'flex'
                        }`}
                    >
                        <div className="hidden md:block p-3 border-b border-gray-200">
                            <div className="relative">
                                <input
                                    type="text"
                                    value={filters.searchQuery}
                                    onChange={(e) =>
                                        setFilters({ ...filters, searchQuery: e.target.value })
                                    }
                                    placeholder="Methode suchen..."
                                    className="w-full border border-gray-300 rounded px-3 py-1.5 pr-8 text-sm"
                                />
                                <MdSearch
                                    className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400"
                                    size={18}
                                />
                            </div>
                        </div>

                        <div className="px-3 py-2 text-xs text-gray-500 border-b border-gray-100">
                            {filteredMethods.length} Methode
                            {filteredMethods.length !== 1 ? 'n' : ''} gefunden
                        </div>

                        <div className="flex-1 overflow-hidden">
                            <MethodList
                                methods={filteredMethods}
                                selectedMethodId={selectedMethodId}
                                onSelectMethod={handleSelectMethod}
                            />
                        </div>
                    </div>

                    {/* Method Detail Column */}
                    {/* Desktop: always visible */}
                    {/* Mobile: visible only when a method is selected */}
                    <div
                        className={`flex-1 bg-white min-w-0 ${
                            selectedMethodId ? 'block' : 'hidden md:block'
                        }`}
                    >
                        <MethodDetail
                            method={selectedMethod}
                            onBack={handleBack}
                            onVoteSummaryChange={handleVoteSummaryChange}
                        />
                    </div>
                </div>
            </div>
        </>
    );
}

export async function getServerSideProps({ locale }: GetServerSidePropsContext) {
    const allMethods = await fetchMethods();

    return {
        props: {
            allMethods,
            ...(await serverSideTranslations(locale ?? 'de', ['common', 'community'])),
        },
    };
}
