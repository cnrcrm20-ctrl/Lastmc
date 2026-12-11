/** Satır içi SVG ikon seti (harici ikon fontu yok). */
type Props = { size?: number; className?: string };

const base = (size = 18) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
});

export const IconHome = ({ size, className }: Props) => (
  <svg {...base(size)} className={className}>
    <path d="M4 11.5 12 4l8 7.5" />
    <path d="M6.5 10.5V20h11v-9.5" />
    <path d="M10 20v-5h4v5" />
  </svg>
);

export const IconNews = ({ size, className }: Props) => (
  <svg {...base(size)} className={className}>
    <rect x="3.5" y="5.5" width="17" height="13" rx="1.5" />
    <path d="M7 9h6M7 12.5h10M7 16h7" />
  </svg>
);

export const IconSettings = ({ size, className }: Props) => (
  <svg {...base(size)} className={className}>
    <circle cx="12" cy="12" r="3.2" />
    <path d="M12 3.5v2.2M12 18.3v2.2M4.9 7.6l1.6 1.6M17.5 14.8l1.6 1.6M3.5 12h2.2M18.3 12h2.2M4.9 16.4l1.6-1.6M17.5 9.2l1.6-1.6" />
  </svg>
);

export const IconDiscord = ({ size, className }: Props) => (
  <svg width={size ?? 18} height={size ?? 18} viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M19.3 5.4A16 16 0 0 0 15.4 4l-.3.6a12 12 0 0 1 3.3 1.1c-3.6-1.7-7.5-1.7-11.1 0C8.5 5.1 9.9 4.5 11 4.2L10.7 4a16 16 0 0 0-3.9 1.4C4.3 9 3.6 12.5 3.9 15.9a15 15 0 0 0 4.6 2.3l.6-1a10 10 0 0 1-1.6-.8l.4-.3a11 11 0 0 0 8.3 0l.4.3c-.5.3-1 .6-1.6.8l.6 1a15 15 0 0 0 4.6-2.3c.4-4-.7-7.5-2.9-10.5ZM9.3 13.9c-.8 0-1.5-.8-1.5-1.7 0-1 .7-1.7 1.5-1.7s1.5.8 1.5 1.7c0 1-.7 1.7-1.5 1.7Zm5.4 0c-.8 0-1.5-.8-1.5-1.7 0-1 .7-1.7 1.5-1.7s1.5.8 1.5 1.7c0 1-.6 1.7-1.5 1.7Z" />
  </svg>
);

export const IconGlobe = ({ size, className }: Props) => (
  <svg {...base(size)} className={className}>
    <circle cx="12" cy="12" r="8.2" />
    <path d="M3.8 12h16.4M12 3.8c2.4 2.2 3.6 5 3.6 8.2S14.4 18 12 20.2C9.6 18 8.4 15.2 8.4 12S9.6 6 12 3.8Z" />
  </svg>
);

export const IconRefresh = ({ size, className }: Props) => (
  <svg {...base(size)} className={className}>
    <path d="M20 12a8 8 0 1 1-2.6-5.9" />
    <path d="M20 4v4.5h-4.5" />
  </svg>
);

export const IconCopy = ({ size, className }: Props) => (
  <svg {...base(size)} className={className}>
    <rect x="9" y="9" width="11" height="11" rx="1.6" />
    <path d="M15 6.2V5.4A1.4 1.4 0 0 0 13.6 4H5.4A1.4 1.4 0 0 0 4 5.4v8.2A1.4 1.4 0 0 0 5.4 15h.8" />
  </svg>
);

export const IconClose = ({ size, className }: Props) => (
  <svg {...base(size)} className={className}>
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);

export const IconMinus = ({ size, className }: Props) => (
  <svg {...base(size)} className={className}>
    <path d="M5 12h14" />
  </svg>
);

export const IconAlert = ({ size, className }: Props) => (
  <svg {...base(size)} className={className}>
    <path d="M12 4.5 20 19H4l8-14.5Z" />
    <path d="M12 10v4.2M12 17h.01" />
  </svg>
);

export const IconCheck = ({ size, className }: Props) => (
  <svg {...base(size)} className={className}>
    <path d="M4.5 12.5 9.5 17.5 19.5 6.5" />
  </svg>
);

export const IconDownload = ({ size, className }: Props) => (
  <svg {...base(size)} className={className}>
    <path d="M12 4v10.5M7.5 10.5 12 15l4.5-4.5" />
    <path d="M5 19h14" />
  </svg>
);

export const IconFolder = ({ size, className }: Props) => (
  <svg {...base(size)} className={className}>
    <path d="M3.5 7.5A1.5 1.5 0 0 1 5 6h4l2 2.4h8A1.5 1.5 0 0 1 20.5 10v7A1.5 1.5 0 0 1 19 18.5H5A1.5 1.5 0 0 1 3.5 17V7.5Z" />
  </svg>
);

export const IconTrash = ({ size, className }: Props) => (
  <svg {...base(size)} className={className}>
    <path d="M4.5 7h15M9 7V4.8h6V7M6.5 7l.8 12.2h9.4L17.5 7" />
    <path d="M10.2 10.5v6M13.8 10.5v6" />
  </svg>
);

export const IconArrow = ({ size, className }: Props) => (
  <svg {...base(size)} className={className}>
    <path d="M5 12h13M13 6.5 18.5 12 13 17.5" />
  </svg>
);
