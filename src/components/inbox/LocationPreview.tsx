import { useMemo } from "react";
import { MapPin, ExternalLink } from "lucide-react";

interface LocationPreviewProps {
  body: string;
  isOwnBubble: boolean;
}

interface ParsedLocation {
  latitude: number;
  longitude: number;
  description?: string;
}

function parseLocation(text: string): ParsedLocation | null {
  if (!text) return null;

  // Formato 1: JSON {"latitude":-23.55,"longitude":-46.63,"description":"..."}
  try {
    const json = JSON.parse(text);
    if (json.latitude && json.longitude) {
      return {
        latitude: Number(json.latitude),
        longitude: Number(json.longitude),
        description: json.description || json.name || undefined,
      };
    }
  } catch {
    // nao e JSON, tentar outros formatos
  }

  // Formato 2: "lat,lng" (ex: "-23.5505,-46.6333")
  const coordRegex = /(-?\d+\.?\d*)\s*,\s*(-?\d+\.?\d*)/;
  const coordMatch = text.match(coordRegex);
  if (coordMatch) {
    const lat = Number(coordMatch[1]);
    const lng = Number(coordMatch[2]);
    if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      return { latitude: lat, longitude: lng };
    }
  }

  // Formato 3: URL do Google Maps (https://maps.google.com/?q=-23.55,-46.63)
  const mapsUrlRegex = /maps\.google\.com[^\s]*[?&]q=(-?\d+\.?\d*),(-?\d+\.?\d*)/;
  const urlMatch = text.match(mapsUrlRegex);
  if (urlMatch) {
    return {
      latitude: Number(urlMatch[1]),
      longitude: Number(urlMatch[2]),
    };
  }

  // Formato 4: Google Maps short link with @lat,lng
  const atRegex = /@(-?\d+\.?\d*),(-?\d+\.?\d*)/;
  const atMatch = text.match(atRegex);
  if (atMatch) {
    return {
      latitude: Number(atMatch[1]),
      longitude: Number(atMatch[2]),
    };
  }

  return null;
}

export function LocationPreview({ body, isOwnBubble }: LocationPreviewProps) {
  const location = useMemo(() => parseLocation(body), [body]);

  if (!location) return null;

  const { latitude, longitude, description } = location;

  // OpenStreetMap static tile via third-party service (no API key needed)
  const tileUrl = `https://staticmap.openstreetmap.de/staticmap.php?center=${latitude},${longitude}&zoom=15&size=320x160&maptype=mapnik&markers=${latitude},${longitude},red-pushpin`;

  const googleMapsUrl = `https://www.google.com/maps?q=${latitude},${longitude}`;

  const bgColor = isOwnBubble ? 'bg-background/15' : 'bg-background/60';
  const borderColor = isOwnBubble ? 'border-primary-foreground/30' : 'border-border/60';

  return (
    <div className={`rounded-lg ${bgColor} border ${borderColor} overflow-hidden min-w-[200px] max-w-[320px]`}>
      {/* Map thumbnail */}
      <div className="relative">
        <img
          src={tileUrl}
          alt={`Mapa: ${latitude}, ${longitude}`}
          loading="lazy"
          className="w-full h-40 object-cover bg-muted"
          onError={(e) => {
            // Fallback se o tile nao carregar
            const target = e.target as HTMLImageElement;
            target.style.display = 'none';
          }}
        />
        {/* Pin overlay (caso imagem nao carregue, mostra icone como fallback) */}
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="bg-destructive text-destructive-foreground rounded-full p-1.5 shadow-lg">
            <MapPin className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Info bar */}
      <div className="p-2 space-y-1">
        {description && (
          <p className="text-xs font-medium truncate">{description}</p>
        )}
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-mono opacity-60">
            {latitude.toFixed(4)}, {longitude.toFixed(4)}
          </span>
          <a
            href={googleMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1 text-[11px] text-primary hover:underline"
            onClick={(e) => e.stopPropagation()}
            aria-label={`Abrir localizacao ${latitude.toFixed(4)}, ${longitude.toFixed(4)} no Google Maps`}
          >
            <ExternalLink className="w-3 h-3" />
            abrir no mapa
          </a>
        </div>
      </div>
    </div>
  );
}
