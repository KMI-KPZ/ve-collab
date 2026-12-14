import { FormEvent, useState } from 'react';
import Link from 'next/link';
import { signIn, useSession } from 'next-auth/react';
import { MdDeleteOutline, MdEdit } from 'react-icons/md';
import { Method, MethodVote, MethodVoteSummary } from '@/interfaces/method/methodInterfaces';
import { fetchDELETE, fetchPOST, useGetMethodVotes } from '@/lib/backend';
import ButtonPrimary from '@/components/common/buttons/ButtonPrimary';
import ButtonSecondary from '@/components/common/buttons/ButtonSecondary';
import ConfirmDialog from '@/components/common/dialogs/Confirm';
import LoadingAnimation from '@/components/common/LoadingAnimation';
import Timestamp from '@/components/common/Timestamp';
import printUsername from '@/components/common/Username';
import UserProfileImage from '@/components/network/UserProfileImage';
import { StarRating, StarRatingInput } from './StarRating';

// same limit as in the backend
const MAX_COMMENT_LENGTH = 2000;

interface VoteInput {
    stars: number;
    comment: string;
    anonymous: boolean;
}

interface Props {
    method: Method;
    /** the summary of the votes changed because the user voted */
    onSummaryChange: (methodId: string, summary: MethodVoteSummary) => void;
}

export default function MethodVotes({ method, onSummaryChange }: Props) {
    const { data: session, status } = useSession();
    const {
        data: votes,
        isLoading,
        error: loadingError,
        mutate,
    } = useGetMethodVotes(method._id, session?.accessToken);

    const [editing, setEditing] = useState<boolean>(false);
    const [saving, setSaving] = useState<boolean>(false);
    const [confirmDelete, setConfirmDelete] = useState<boolean>(false);
    const [error, setError] = useState<string | null>(null);

    if (status === 'loading') return null;

    if (status !== 'authenticated') {
        return (
            <section>
                <h3 className="text-lg font-bold text-gray-900 mb-2">Bewertungen</h3>
                <p className="text-sm text-gray-600 mb-3">
                    Melden Sie sich an, um diese Methode zu bewerten und die Bewertungen anderer Personen zu sehen.
                </p>
                <ButtonPrimary label="Anmelden" onClick={() => signIn('keycloak')} />
            </section>
        );
    }

    const ownVote = votes.find((vote) => vote.username === session.user.preferred_username);
    const otherVotes = votes.filter((vote) => vote !== ownVote);

    // POST and DELETE both answer with the new summary of the votes
    const afterChange = async (response: MethodVoteSummary) => {
        onSummaryChange(method._id, {
            vote_count: response.vote_count,
            average_stars: response.average_stars,
        });
        // leave the form only once the changed vote is loaded, otherwise the old one flashes up
        await mutate();
        setEditing(false);
    };

    const saveVote = async (vote: VoteInput) => {
        setSaving(true);
        setError(null);
        const response = await fetchPOST(
            `/methods/${method._id}/votes`,
            vote,
            session.accessToken
        );

        if (response.success) {
            await afterChange(response);
        } else {
            setError('Ihre Bewertung konnte nicht gespeichert werden.');
        }
        setSaving(false);
    };

    const deleteVote = async () => {
        setError(null);
        const response = await fetchDELETE(
            `/methods/${method._id}/votes`,
            undefined,
            session.accessToken
        );

        if (response.success) {
            await afterChange(response);
        } else {
            setError('Ihre Bewertung konnte nicht gelöscht werden.');
        }
    };

    return (
        <section>
            <h3 className="text-lg font-bold text-gray-900 mb-3">Bewertungen</h3>

            {isLoading ? (
                <LoadingAnimation size="small" />
            ) : loadingError ? (
                <p className="text-sm text-red-600">
                    Die Bewertungen konnten nicht geladen werden.
                </p>
            ) : (
                <>
                    <div className="rounded-md border border-gray-200 p-3 mb-4">
                        <div className="text-sm font-semibold text-gray-600 mb-2">
                            Ihre Bewertung
                            {ownVote?.anonymous && !editing && ' (anonym)'}
                        </div>
                        {ownVote && !editing ? (
                            <OwnVote
                                vote={ownVote}
                                onEdit={() => setEditing(true)}
                                onDelete={() => setConfirmDelete(true)}
                            />
                        ) : (
                            <VoteForm
                                initialVote={ownVote}
                                saving={saving}
                                onSubmit={saveVote}
                                onCancel={editing ? () => setEditing(false) : undefined}
                            />
                        )}
                        {error && <p className="text-sm text-red-600 mt-2">{error}</p>}
                    </div>

                    {otherVotes.length === 0 ? (
                        <p className="text-sm text-gray-500">
                            Andere haben diese Methode noch nicht bewertet.
                        </p>
                    ) : (
                        <ul className="divide-y divide-gray-100">
                            {otherVotes.map((vote, index) => (
                                <li key={vote.username ?? `anonymous-${index}`} className="py-3">
                                    <OtherVote vote={vote} />
                                </li>
                            ))}
                        </ul>
                    )}
                </>
            )}

            {confirmDelete && (
                <ConfirmDialog
                    message="Möchten Sie Ihre Bewertung wirklich löschen?"
                    callback={(proceed) => {
                        setConfirmDelete(false);
                        if (proceed) deleteVote();
                    }}
                />
            )}
        </section>
    );
}

function VoteForm({
    initialVote,
    saving,
    onSubmit,
    onCancel,
}: {
    initialVote?: MethodVote;
    saving: boolean;
    onSubmit: (vote: VoteInput) => void;
    onCancel?: () => void;
}) {
    const [stars, setStars] = useState<number>(initialVote?.stars ?? 0);
    const [comment, setComment] = useState<string>(initialVote?.comment ?? '');
    const [anonymous, setAnonymous] = useState<boolean>(initialVote?.anonymous ?? false);

    const submit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (!stars || saving) return;
        onSubmit({ stars, comment, anonymous });
    };

    return (
        <form onSubmit={submit} className="flex flex-col gap-2">
            <StarRatingInput value={stars} onChange={setStars} />
            <textarea
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                maxLength={MAX_COMMENT_LENGTH}
                rows={3}
                placeholder="Ihre Erfahrungen mit dieser Methode (optional)"
                className="w-full border border-gray-300 rounded px-3 py-2 text-sm"
            />
            <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                <input
                    type="checkbox"
                    checked={anonymous}
                    onChange={(e) => setAnonymous(e.target.checked)}
                />
                Anonym bewerten (Ihr Name wird nicht angezeigt)
            </label>
            <div className="flex justify-end gap-2">
                {onCancel && <ButtonSecondary label="Abbrechen" onClick={onCancel} />}
                <button
                    type="submit"
                    disabled={!stars || saving}
                    className="py-2 px-4 rounded-lg bg-ve-collab-orange text-white cursor-pointer disabled:cursor-default disabled:bg-ve-collab-orange/75"
                >
                    {initialVote ? 'Speichern' : 'Bewerten'}
                </button>
            </div>
        </form>
    );
}

function OwnVote({
    vote,
    onEdit,
    onDelete,
}: {
    vote: MethodVote;
    onEdit: () => void;
    onDelete: () => void;
}) {
    return (
        <div>
            <div className="flex items-center gap-2">
                <StarRating rating={vote.stars} size={16} />
                <Timestamp
                    relative={true}
                    timestamp={vote.updated_at}
                    showTitle={true}
                    className="text-xs text-gray-500"
                />
                <div className="ml-auto flex">
                    <button
                        className="p-2 rounded-full cursor-pointer hover:bg-ve-collab-blue-light"
                        title="Bewertung bearbeiten"
                        onClick={onEdit}
                    >
                        <MdEdit />
                    </button>
                    <button
                        className="p-2 rounded-full cursor-pointer hover:bg-ve-collab-blue-light"
                        title="Bewertung löschen"
                        onClick={onDelete}
                    >
                        <MdDeleteOutline />
                    </button>
                </div>
            </div>
            {vote.comment && (
                <p className="mt-2 text-sm text-gray-800 whitespace-pre-line">{vote.comment}</p>
            )}
        </div>
    );
}

/** picture, name and time of a vote, linking to the profile of the voter unless anonymous */
function VoteHeader({ vote }: { vote: MethodVote }) {
    const header = (
        <>
            <UserProfileImage
                profile_pic={vote.author?.profile_pic}
                chosen_achievement={vote.author?.chosen_achievement}
            />
            <div className="flex flex-col">
                <span className="font-bold group-hover:underline">
                    {vote.author
                        ? printUsername(vote.author)
                        : vote.username
                          ? printUsername({ username: vote.username, first_name: '', last_name: '' })
                          : 'Anonym'}
                </span>
                <Timestamp
                    relative={true}
                    timestamp={vote.updated_at}
                    showTitle={true}
                    className="text-xs text-gray-500"
                />
            </div>
        </>
    );

    if (!vote.username) {
        return <div className="flex items-center">{header}</div>;
    }

    return (
        <Link
            href={`/profile/user/${vote.username}`}
            className="group flex items-center cursor-pointer"
        >
            {header}
        </Link>
    );
}

function OtherVote({ vote }: { vote: MethodVote }) {
    return (
        <div>
            <div className="flex items-center">
                <VoteHeader vote={vote} />
                <StarRating rating={vote.stars} size={14} className="ml-auto" />
            </div>
            {vote.comment && (
                <p className="mt-2 text-sm text-gray-800 whitespace-pre-line">{vote.comment}</p>
            )}
        </div>
    );
}
