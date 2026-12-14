import { Method } from '@/interfaces/method/methodInterfaces';
import { MdChevronRight } from 'react-icons/md';
import { StarRating } from './StarRating';

interface MethodListProps {
    methods: Method[];
    selectedMethodId: string | null;
    onSelectMethod: (id: string) => void;
}

export default function MethodList({ methods, selectedMethodId, onSelectMethod }: MethodListProps) {
    return (
        <div className="h-full overflow-y-auto">
            <ul className="divide-y divide-gray-200">
                {methods.length === 0 && (
                    <li className="p-4 text-sm text-gray-500 text-center">
                        Keine Methoden gefunden.
                    </li>
                )}
                {methods.map((method) => (
                    <li
                        key={method._id}
                        onClick={() => onSelectMethod(method._id)}
                        className={`flex items-center gap-3 px-3 py-3 cursor-pointer hover:bg-gray-50 transition-colors ${
                            selectedMethodId === method._id
                                ? 'bg-ve-collab-blue-light border-l-4 border-ve-collab-blue'
                                : ''
                        }`}
                    >
                        <div className="min-w-0 flex-1">
                            <div className="font-medium text-sm truncate">{method.title}</div>
                            <div className="flex items-center gap-1">
                                <StarRating rating={method.average_stars ?? 0} />
                                {method.vote_count > 0 && (
                                    <span className="text-xs text-gray-500">
                                        ({method.vote_count})
                                    </span>
                                )}
                            </div>
                        </div>
                        <MdChevronRight className="text-gray-400 shrink-0" size={20} />
                    </li>
                ))}
            </ul>
        </div>
    );
}
