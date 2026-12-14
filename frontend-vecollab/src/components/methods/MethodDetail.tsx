import React from 'react';
import { Method, MethodVoteSummary } from '@/interfaces/method/methodInterfaces';
import { MdArrowBack } from 'react-icons/md';
import { AVIVA_PHASES, IKAP_PHASES, PhaseNames } from './methodPhases';
import MethodVotes from './MethodVotes';
import { StarRating } from './StarRating';

interface MethodDetailProps {
    method: Method | null;
    onBack: () => void;
    /** the summary of the votes on a method changed because the user voted */
    onVoteSummaryChange: (methodId: string, summary: MethodVoteSummary) => void;
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <tr className="border-b border-gray-100">
            <th className="py-2 pr-4 text-sm font-semibold text-gray-600 align-top whitespace-nowrap">
                {label}
            </th>
            <td className="py-2 text-sm text-gray-800">{children}</td>
        </tr>
    );
}

function RangeDisplay({
    min,
    max,
    minLabel,
    maxLabel,
    unit,
}: {
    min?: number | null;
    max?: number | null;
    minLabel: string;
    maxLabel: string;
    unit: string;
}) {
    const parts: string[] = [];
    if (min != null && min > 0) parts.push(`${minLabel} ${min}`);
    if (max != null && max > 0) parts.push(`${maxLabel} ${max}`);
    if (parts.length === 0) return null;
    return (
        <span>
            {parts.join(' - ')} {unit}
        </span>
    );
}

/** the average stars and the number of votes */
function VoteSummary({ vote_count, average_stars }: MethodVoteSummary) {
    if (!vote_count || average_stars == null) {
        return <p className="mt-1 text-sm text-gray-500">Noch keine Bewertungen</p>;
    }

    return (
        <div className="mt-1 flex items-center gap-2 text-sm text-gray-600">
            <StarRating rating={average_stars} size={16} />
            <span>
                {average_stars.toLocaleString('de-DE', {
                    minimumFractionDigits: 1,
                    maximumFractionDigits: 1,
                })}{' '}
                ({vote_count} {vote_count === 1 ? 'Bewertung' : 'Bewertungen'})
            </span>
        </div>
    );
}

export default function MethodDetail({ method, onBack, onVoteSummaryChange }: MethodDetailProps) {
    if (!method) {
        return (
            <div className="flex items-center justify-center h-full text-gray-400 text-sm">
                Wählen Sie eine Methode aus der Liste aus.
            </div>
        );
    }

    return (
        <div className="h-full overflow-y-auto p-4">
            {/* Back button - visible only on mobile */}
            <button
                onClick={onBack}
                className="md:hidden flex items-center gap-1 text-ve-collab-blue hover:underline mb-3 text-sm"
            >
                <MdArrowBack size={18} />
                Zurück zur Liste
            </button>

            <div className="flex items-start gap-4 mb-4">
                <div>
                    <h2 className="text-xl font-bold text-gray-900">{method.title}</h2>
                    {method.alternative_title && (
                        <p className="text-sm text-gray-500">{method.alternative_title}</p>
                    )}
                    <VoteSummary
                        vote_count={method.vote_count}
                        average_stars={method.average_stars}
                    />
                </div>
            </div>

            {/* Properties table */}
            <table className="w-full">
                <tbody>
                    {method.social_form?.length > 0 && (
                        <DetailRow label="Sozialform">{method.social_form.join(', ')}</DetailRow>
                    )}
                    {method.phase?.length > 0 && (
                        <DetailRow label="AVIVA-Phase(n)">
                            <PhaseNames
                                names={Object.keys(AVIVA_PHASES)
                                    .filter((phase) => method.phase.includes(phase))
                                    .map((phase) => AVIVA_PHASES[phase])}
                            />
                        </DetailRow>
                    )}
                    {method.sub_phase?.length > 0 && (
                        <DetailRow label="AVIVA-Unterphase(n)">
                            {method.sub_phase.join(', ')}
                        </DetailRow>
                    )}
                    {method.room_spec?.length > 0 && (
                        <DetailRow label="IKAP-Phase(n)">
                            <PhaseNames
                                names={IKAP_PHASES.filter((phase) =>
                                    method.room_spec.includes(phase)
                                )}
                            />
                        </DetailRow>
                    )}
                    {method.result && (
                        <DetailRow label="IKAP-Phase(n) (Kommentar)">{method.result}</DetailRow>
                    )}
                    {method.course_type?.length > 0 && (
                        <DetailRow label="Art der Veranstaltung">
                            {method.course_type.join(', ')}
                        </DetailRow>
                    )}
                    {(method.participants_min != null || method.participants_max != null) && (
                        <DetailRow label="Gruppengröße">
                            <RangeDisplay
                                min={method.participants_min}
                                max={method.participants_max}
                                minLabel=""
                                maxLabel=""
                                unit="Personen"
                            />
                        </DetailRow>
                    )}
                    {method.participants_comment && (
                        <DetailRow label="Gruppengröße (Kommentar)">
                            {method.participants_comment}
                        </DetailRow>
                    )}
                    {method.proceeding && (
                        <DetailRow label="Ablauf">
                            <p className="whitespace-pre-line">{method.proceeding}</p>
                        </DetailRow>
                    )}
                    {method.phase_proceeding && (
                        <DetailRow label="Phasenspezifischer Ablauf">
                            <p className="whitespace-pre-line">{method.phase_proceeding}</p>
                        </DetailRow>
                    )}
                    {method.seating && (
                        <DetailRow label="technische Voraussetzungen">
                            <p className="whitespace-pre-line">{method.seating}</p>
                        </DetailRow>
                    )}
                    {method.material?.length > 0 && (
                        <DetailRow label="Lehrendenprofil">{method.material.join(', ')}</DetailRow>
                    )}
                    {method.time_min != null && (
                        <DetailRow label="Zeitaufwand">
                            <RangeDisplay
                                min={method.time_min}
                                max={method.time_max}
                                minLabel=""
                                maxLabel=""
                                unit="Minuten"
                            />
                        </DetailRow>
                    )}
                    {method.time_comment && (
                        <DetailRow label="Zeitaufwand (Kommentar)">{method.time_comment}</DetailRow>
                    )}
                    {method.experiences && (
                        <DetailRow label="Erfahrungen">
                            <p className="whitespace-pre-line">{method.experiences}</p>
                        </DetailRow>
                    )}
                    {method.variations && (
                        <DetailRow label="Arten">
                            <p className="whitespace-pre-line">{method.variations}</p>
                        </DetailRow>
                    )}
                    {method.examples && (
                        <DetailRow label="Beispiele">
                            <p className="whitespace-pre-line">{method.examples}</p>
                        </DetailRow>
                    )}
                    {method.tips && (
                        <DetailRow label="Tipps">
                            <p className="whitespace-pre-line">{method.tips}</p>
                        </DetailRow>
                    )}
                    {method.visualization && (
                        <DetailRow label="Visualisierung">
                            <p className="whitespace-pre-line">{method.visualization}</p>
                        </DetailRow>
                    )}
                    {method.links && (
                        <DetailRow label="Weblinks">
                            <p className="whitespace-pre-line">{method.links}</p>
                        </DetailRow>
                    )}
                    {method.citations && (
                        <DetailRow label="Referenzen">
                            <p className="whitespace-pre-line">{method.citations}</p>
                        </DetailRow>
                    )}
                </tbody>
            </table>

            <div className="mt-8 pt-4 border-t border-gray-200">
                <MethodVotes
                    key={method._id}
                    method={method}
                    onSummaryChange={onVoteSummaryChange}
                />
            </div>
        </div>
    );
}
