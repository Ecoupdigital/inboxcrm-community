import React from 'react';
import { ExternalLink } from 'lucide-react';

export interface LinkPreviewData {
  url: string;
  title?: string | null;
  description?: string | null;
  image?: string | null;
  site_name?: string | null;
}

interface LinkPreviewCardProps {
  previews: LinkPreviewData[];
  isOwnMessage: boolean;
}

function getHostname(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export const LinkPreviewCard = React.memo(function LinkPreviewCard({
  previews,
  isOwnMessage,
}: LinkPreviewCardProps) {
  if (!previews || previews.length === 0) return null;

  return (
    <div className="mt-2 space-y-2">
      {previews.map((preview, i) => (
        <a
          key={i}
          href={preview.url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Link preview: ${preview.title || preview.url}`}
          className={`block rounded-md overflow-hidden border transition-opacity hover:opacity-80 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-primary ${
            isOwnMessage
              ? 'border-primary-foreground/20 bg-primary-foreground/10'
              : 'border-border/60 bg-background/40'
          }`}
        >
          <div className="flex">
            {preview.image && (
              <div className="flex-shrink-0 w-20 h-20">
                <img
                  src={preview.image}
                  alt=""
                  className="w-full h-full object-cover"
                  loading="lazy"
                  onError={(e) => {
                    (e.target as HTMLImageElement).style.display = 'none';
                  }}
                />
              </div>
            )}
            <div className="flex-1 min-w-0 p-2">
              <div className="flex items-center gap-1 mb-0.5">
                <ExternalLink className="w-3 h-3 opacity-50 flex-shrink-0" aria-hidden="true" />
                <span className="text-[10px] opacity-50 truncate">
                  {preview.site_name || getHostname(preview.url)}
                </span>
              </div>
              {preview.title && (
                <p className="text-xs font-medium line-clamp-1">{preview.title}</p>
              )}
              {preview.description && (
                <p className="text-[11px] opacity-70 line-clamp-2 mt-0.5">
                  {preview.description}
                </p>
              )}
            </div>
          </div>
        </a>
      ))}
    </div>
  );
});
