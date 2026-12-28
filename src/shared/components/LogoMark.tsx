export function LogoMark({ size = 24 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="24" height="24" rx="6" fill="var(--primary)" />
      <path
        d="M7 9V7.5C7 7.22 7.22 7 7.5 7H9M15 7H16.5C16.78 7 17 7.22 17 7.5V9M17 15V16.5C17 16.78 16.78 17 16.5 17H15M9 17H7.5C7.22 17 7 16.78 7 16.5V15"
        stroke="white"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <circle cx="12" cy="12" r="2.2" fill="white" />
    </svg>
  );
}
