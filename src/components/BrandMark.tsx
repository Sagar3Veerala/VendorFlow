export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="32" height="32" rx="8" fill="#4338CA" />
      <path
        d="M9 11.5L15.2 21.5H16.8L23 11.5"
        stroke="white"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M12.5 11.5H19.5"
        stroke="#C7D2FE"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}
