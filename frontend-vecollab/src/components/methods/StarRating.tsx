import { useState } from 'react';
import { FaRegStar, FaStar, FaStarHalfAlt } from 'react-icons/fa';

const STARS = [1, 2, 3, 4, 5];

interface StarRatingProps {
    /** 0-5, shown rounded to half stars */
    rating: number;
    size?: number;
    className?: string;
}

/** read-only display of a rating */
export function StarRating({ rating, size = 12, className = '' }: StarRatingProps) {
    const halfStars = Math.round(rating * 2);

    return (
        <span
            role="img"
            aria-label={`${halfStars / 2} von 5 Sternen`}
            className={`inline-flex shrink-0 text-ve-collab-orange ${className}`}
        >
            {STARS.map((star) =>
                halfStars >= star * 2 ? (
                    <FaStar key={star} size={size} />
                ) : halfStars === star * 2 - 1 ? (
                    <FaStarHalfAlt key={star} size={size} />
                ) : (
                    <FaRegStar key={star} size={size} className="text-gray-300" />
                )
            )}
        </span>
    );
}

interface StarRatingInputProps {
    /** the chosen stars, 0 if none are chosen yet */
    value: number;
    onChange: (stars: number) => void;
    size?: number;
}

/** choose 1-5 stars, previewing the choice while hovering */
export function StarRatingInput({ value, onChange, size = 24 }: StarRatingInputProps) {
    const [hovered, setHovered] = useState<number>(0);
    const shown = hovered || value;

    return (
        <div
            role="radiogroup"
            aria-label="Sterne"
            className="inline-flex text-ve-collab-orange"
            onMouseLeave={() => setHovered(0)}
        >
            {STARS.map((star) => (
                <button
                    key={star}
                    type="button"
                    role="radio"
                    aria-checked={value === star}
                    aria-label={`${star} von 5 Sternen`}
                    title={`${star} von 5 Sternen`}
                    className="p-0.5 cursor-pointer"
                    onClick={() => onChange(star)}
                    onMouseEnter={() => setHovered(star)}
                >
                    {star <= shown ? (
                        <FaStar size={size} />
                    ) : (
                        <FaRegStar size={size} className="text-gray-300" />
                    )}
                </button>
            ))}
        </div>
    );
}
