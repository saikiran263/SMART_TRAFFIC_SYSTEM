import React, { useEffect, useRef, useState } from 'react';
import { MapPin, Plus, Search, X } from 'lucide-react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { useCity } from '../store/cityStore';
import type { GeoPoint } from '../types/city';

interface PlacesAutocompleteInnerProps {
  query: string;
  centerGeo: GeoPoint;
  cityId: string;
  onSelectPlace: (input: { name: string; geo: GeoPoint; placeId?: string }) => void;
}

/**
 * Rendered ONLY when <APIProvider> is mounted so useMapsLibrary('places')
 * is called unconditionally under React's Rules of Hooks.
 */
function PlacesAutocompleteInner({
  query,
  centerGeo,
  cityId,
  onSelectPlace,
}: PlacesAutocompleteInnerProps) {
  const placesLib = useMapsLibrary('places');
  const [placeSuggestions, setPlaceSuggestions] = useState<
    google.maps.places.AutocompleteSuggestion[]
  >([]);
  const [loadingPlaces, setLoadingPlaces] = useState(false);
  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const lastKeyRef = useRef<string>('');

  useEffect(() => {
    const trimmed = query.trim();
    if (!placesLib || trimmed.length < 3) {
      setPlaceSuggestions([]);
      setLoadingPlaces(false);
      return;
    }
    const key = `${cityId}::${trimmed}`;
    if (lastKeyRef.current === key) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      lastKeyRef.current = key;
      setLoadingPlaces(true);
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
      }
      placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: trimmed,
        sessionToken: sessionTokenRef.current,
        includedRegionCodes: ['in'],
        locationBias: {
          center: centerGeo,
          radius: 18000,
        },
      })
        .then((res) => {
          if (cancelled) return;
          setPlaceSuggestions(res.suggestions.slice(0, 4));
          setLoadingPlaces(false);
        })
        .catch(() => {
          if (cancelled) return;
          setPlaceSuggestions([]);
          setLoadingPlaces(false);
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [placesLib, query, cityId, centerGeo]);

  const handleSelect = async (suggestion: google.maps.places.AutocompleteSuggestion) => {
    const pred = suggestion.placePrediction;
    if (!pred) return;
    try {
      const place = pred.toPlace();
      await place.fetchFields({ fields: ['id', 'displayName', 'location'] });
      if (place.location) {
        onSelectPlace({
          name: place.displayName ?? pred.text.toString(),
          geo: { lat: place.location.lat(), lng: place.location.lng() },
          placeId: place.id,
        });
      }
      sessionTokenRef.current = null;
    } catch {
      // handled gracefully without crashing UI
    }
  };

  if (query.trim().length < 3) return null;

  return (
    <div className="border-t border-[#263344]">
      <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8] bg-[#0B1018]/70">
        Add Hub via Google Places
      </div>
      {loadingPlaces ? (
        <div className="px-2.5 py-2 text-[11px] text-[#94A3B8]">Searching Google Places…</div>
      ) : placeSuggestions.length === 0 ? (
        <div className="px-2.5 py-2 text-[11px] text-[#94A3B8]">No place results</div>
      ) : (
        placeSuggestions.map((s, idx) => (
          <button
            key={s.placePrediction?.placeId ?? idx}
            type="button"
            onClick={() => void handleSelect(s)}
            className="w-full px-2.5 py-1.5 flex items-center gap-1.5 hover:bg-[#182332] text-left cursor-pointer text-sky-200"
          >
            <Plus className="w-3 h-3 shrink-0" />
            <span className="truncate">{s.placePrediction?.text.toString()}</span>
          </button>
        ))
      )}
    </div>
  );
}

export function PlacesSearchInput() {
  const { state, focusJunction, setSelectedAsset, addCustomJunction, setActiveSection } = useCity();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const hasBrowserKey = Boolean(
    import.meta.env.VITE_GOOGLE_MAPS_API_KEY &&
      String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY).trim().length > 0
  );

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onClick);
    return () => window.removeEventListener('mousedown', onClick);
  }, []);

  const trimmed = query.trim().toLowerCase();
  const matchedJunctions = trimmed
    ? Object.values(state.intersections)
        .filter((j) => j.name.toLowerCase().includes(trimmed))
        .slice(0, 6)
    : Object.values(state.intersections).slice(0, 6);

  const matchedAssets = trimmed
    ? [
        ...Object.values(state.buses)
          .filter((b) => b.label.toLowerCase().includes(trimmed) || b.id.toLowerCase().includes(trimmed))
          .map((b) => ({
            kind: 'bus' as const,
            id: b.id,
            label: `Bus ${b.label}`,
            sub: `${b.occupancy}/${b.capacity} pax`,
          })),
        ...Object.values(state.resources)
          .filter((r) => r.callsign.toLowerCase().includes(trimmed) || r.id.toLowerCase().includes(trimmed))
          .map((r) => ({
            kind: 'resource' as const,
            id: r.id,
            label: `${r.callsign} (${r.id})`,
            sub: r.status.replace('_', ' '),
          })),
        ...Object.values(state.incidents)
          .filter(
            (i) =>
              i.status !== 'resolved' &&
              (i.id.toLowerCase().includes(trimmed) || i.title.toLowerCase().includes(trimmed))
          )
          .map((i) => ({
            kind: 'incident' as const,
            id: i.id,
            label: `${i.id}: ${i.title}`,
            sub: `Sev ${i.severity}/5`,
          })),
      ].slice(0, 4)
    : [];

  return (
    <div ref={containerRef} className="relative w-44 sm:w-56 lg:w-72">
      <div className="flex items-center bg-[#0B1018] border border-[#263344] rounded px-2 h-8 focus-within:border-[#38BDF8]">
        <Search className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
        <input
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          placeholder="Search junctions, buses, places…"
          aria-label="Global junction and place search"
          className="flex-1 bg-transparent px-2 text-xs text-[#F1F5F9] placeholder-[#64748B] outline-none min-w-0"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Clear search"
            className="text-[#94A3B8] hover:text-white cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        )}
      </div>

      {open && (
        <div className="absolute left-0 right-0 top-9 z-50 bg-[#111925] border border-[#263344] rounded shadow-2xl overflow-hidden text-xs max-h-80 overflow-y-auto">
          {matchedJunctions.length > 0 && (
            <div>
              <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8] bg-[#0B1018]/70">
                Monitored Junctions
              </div>
              {matchedJunctions.map((j) => (
                <button
                  key={j.id}
                  type="button"
                  onClick={() => {
                    setActiveSection('overview');
                    focusJunction(j.id);
                    setOpen(false);
                    setQuery('');
                  }}
                  className="w-full px-2.5 py-1.5 flex items-center justify-between hover:bg-[#182332] text-left cursor-pointer"
                >
                  <span className="flex items-center gap-1.5 text-[#F1F5F9] truncate">
                    <MapPin className="w-3 h-3 text-[#38BDF8] shrink-0" />
                    <span className="truncate">{j.name}</span>
                  </span>
                  <span className="font-mono text-[10px] text-[#94A3B8] tabular-nums shrink-0">
                    {Math.round(j.risk?.score ?? 0)}
                  </span>
                </button>
              ))}
            </div>
          )}

          {matchedAssets.length > 0 && (
            <div className="border-t border-[#263344]">
              <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8] bg-[#0B1018]/70">
                Live Assets
              </div>
              {matchedAssets.map((a) => (
                <button
                  key={`${a.kind}-${a.id}`}
                  type="button"
                  onClick={() => {
                    setActiveSection('overview');
                    setSelectedAsset({ kind: a.kind, id: a.id });
                    setOpen(false);
                    setQuery('');
                  }}
                  className="w-full px-2.5 py-1.5 flex items-center justify-between hover:bg-[#182332] text-left cursor-pointer"
                >
                  <span className="text-[#F1F5F9] truncate">{a.label}</span>
                  <span className="text-[10px] text-[#94A3B8] capitalize shrink-0">{a.sub}</span>
                </button>
              ))}
            </div>
          )}

          {matchedJunctions.length === 0 && matchedAssets.length === 0 && !hasBrowserKey && (
            <div className="px-2.5 py-2.5 text-[11px] text-[#94A3B8]">
              No matching junctions or active assets.
            </div>
          )}

          {hasBrowserKey && (
            <PlacesAutocompleteInner
              query={query}
              centerGeo={state.config.centerGeo}
              cityId={state.config.cityId}
              onSelectPlace={(input) => {
                setActiveSection('overview');
                addCustomJunction(input);
                setQuery('');
                setOpen(false);
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
