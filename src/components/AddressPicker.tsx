import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import MapView, { Marker, UrlTile } from 'react-native-maps';

/* ------------------------------------------------------------------ */
/* Config - no API key needed                                          */
/* ------------------------------------------------------------------ */

const PHOTON = 'https://photon.komoot.io';

// OpenStreetMap's public tile server is fine for development and light use.
// For a production app, switch to a tile provider (MapTiler, Stadia, Geoapify...).
const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

export type PickedLocation = {
  address: string;
  latitude: number;
  longitude: number;
  placeId: string | null;
};

type Suggestion = {
  id: string;
  main: string;
  secondary: string;
  address: string;
  latitude: number;
  longitude: number;
};

type Props = {
  value: PickedLocation | null;
  onChange: (loc: PickedLocation | null) => void;
  colors: Record<string, string>;
  onFocus?: () => void;
};

/* ------------------------------------------------------------------ */
/* Photon helpers                                                      */
/* ------------------------------------------------------------------ */

const buildAddress = (p: any) => {
  const street = [p.housenumber, p.street].filter(Boolean).join(' ');
  const parts = [
    p.name && p.name !== p.street ? p.name : null,
    street || null,
    p.district,
    p.city,
    p.state,
    p.postcode,
    p.country,
  ].filter(Boolean);
  return Array.from(new Set(parts)).join(', ');
};

const featureToSuggestion = (f: any): Suggestion => {
  const p = f.properties ?? {};
  const address = buildAddress(p);
  const street = [p.housenumber, p.street].filter(Boolean).join(' ');
  const main = p.name ?? (street || address);
  const secondary = address.startsWith(main)
    ? address.slice(main.length).replace(/^,\s*/, '')
    : address;

  return {
    id: `${p.osm_type ?? 'x'}${p.osm_id ?? Math.random()}`,
    main,
    secondary,
    address,
    latitude: f.geometry.coordinates[1],
    longitude: f.geometry.coordinates[0],
  };
};

async function reverseGeocode(lat: number, lng: number): Promise<string | null> {
  try {
    const res = await fetch(`${PHOTON}/reverse?lat=${lat}&lon=${lng}`);
    const json = await res.json();
    const f = json.features?.[0];
    if (f) return buildAddress(f.properties ?? {}) || null;
  } catch {}

  // fallback: the phone's built-in geocoder (also free, no key)
  try {
    const [a] = await Location.reverseGeocodeAsync({
      latitude: lat,
      longitude: lng,
    });
    if (a) {
      return [a.name, a.street, a.district, a.city, a.region, a.postalCode, a.country]
        .filter(Boolean)
        .join(', ');
    }
  } catch {}
  return null;
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

async function searchPhoton(query: string): Promise<Suggestion[]> {
  const res = await fetch(
    `${PHOTON}/api/?q=${encodeURIComponent(query)}&limit=5`,
    { headers: { Accept: 'application/json' } }
  );
  if (!res.ok) throw new Error(`Photon HTTP ${res.status}`);
  const json = await res.json();
  return (json.features ?? []).map(featureToSuggestion);
}

// Fallback if Photon is down or blocked
async function searchNominatim(query: string): Promise<Suggestion[]> {
  const res = await fetch(
    `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(
      query
    )}&format=jsonv2&limit=5`,
    { headers: { Accept: 'application/json', 'Accept-Language': 'en' } }
  );
  if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`);
  const json = await res.json();
  return (json ?? []).map((item: any): Suggestion => {
    const full: string = item.display_name ?? '';
    const main: string = item.name || full.split(',')[0];
    return {
      id: `n${item.place_id}`,
      main,
      secondary: full.startsWith(main)
        ? full.slice(main.length).replace(/^,\s*/, '')
        : full,
      address: full,
      latitude: parseFloat(item.lat),
      longitude: parseFloat(item.lon),
    };
  });
}

export default function AddressPicker({ value, onChange, colors, onFocus }: Props) {
  const [query, setQuery] = useState(value?.address ?? '');
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mapRef = useRef<MapView>(null);
  const skipSearch = useRef(false);
  const requestId = useRef(0);

  /* ---- autocomplete (debounced) ---- */
  useEffect(() => {
    if (skipSearch.current) {
      skipSearch.current = false;
      return;
    }

    if (value && query !== value.address) onChange(null);

    if (query.trim().length < 3) {
      setSuggestions([]);
      return;
    }

    const id = ++requestId.current;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        let results: Suggestion[] = [];
        try {
          results = await searchPhoton(query);
          if (results.length === 0) results = await searchNominatim(query);
        } catch (e) {
          if (__DEV__) {
            console.log('Photon failed, trying Nominatim:', e);
          }
          results = await searchNominatim(query);
        }
        if (id !== requestId.current) return; // stale response
        setSuggestions(results);
        if (results.length === 0) {
          setError('No matches found. Try adding the city or area.');
        }
      } catch (e) {
        if (__DEV__) {
          console.log('Address search failed:', e);
        }
        if (id === requestId.current) {
          setSuggestions([]);
          setError('Search failed. Check your internet connection and try again.');
        }
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    }, 450); // be polite to the free public server

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  /* ---- keep the map centered on the picked location ---- */
  useEffect(() => {
    if (!value) return;
    mapRef.current?.animateToRegion(
      {
        latitude: value.latitude,
        longitude: value.longitude,
        latitudeDelta: 0.005,
        longitudeDelta: 0.005,
      },
      400
    );
  }, [value?.latitude, value?.longitude]);

  /* ---- pick a suggestion (coordinates already included) ---- */
  const selectSuggestion = (s: Suggestion) => {
    skipSearch.current = true;
    setQuery(s.address);
    setSuggestions([]);
    onChange({
      address: s.address,
      latitude: s.latitude,
      longitude: s.longitude,
      placeId: s.id,
    });
  };

  /* ---- use device location ---- */
  const useCurrentLocation = async () => {
    setLocating(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(
          'Permission needed',
          'Allow location access to detect your shop address.'
        );
        return;
      }
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });
      const { latitude, longitude } = pos.coords;
      const address =
        (await reverseGeocode(latitude, longitude)) ??
        `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;

      skipSearch.current = true;
      setQuery(address);
      setSuggestions([]);
      onChange({ address, latitude, longitude, placeId: null });
    } catch {
      Alert.alert('Could not get your location', 'Please type the address instead.');
    } finally {
      setLocating(false);
    }
  };

  /* ---- marker dragged ---- */
  const onMarkerDragEnd = async (lat: number, lng: number) => {
    const address =
      (await reverseGeocode(lat, lng)) ?? value?.address ?? `${lat}, ${lng}`;
    skipSearch.current = true;
    setQuery(address);
    onChange({
      address,
      latitude: lat,
      longitude: lng,
      placeId: value?.placeId ?? null,
    });
  };

  /* ---------------------------------------------------------------- */

  return (
    <View>
      {/* input row */}
      <View className="flex-row items-center px-4 py-3">
        <MaterialCommunityIcons
          name="map-marker-outline"
          size={22}
          color={colors.accent}
          style={{ width: 30 }}
        />
        <View className="flex-1 ml-2">
          <Text
            className="text-[11px] tracking-wider font-medium"
            style={{ color: colors.muted }}
          >
            PHYSICAL ADDRESS
          </Text>
          <TextInput
            value={query}
            onChangeText={setQuery}
            onFocus={onFocus}
            placeholder="Search your shop address"
            placeholderTextColor={colors.placeholder}
            className="text-[15px] font-semibold p-0 mt-0.5"
            style={{ color: colors.text }}
            autoCorrect={false}
          />
        </View>
        {loading ? (
          <ActivityIndicator size="small" color={colors.accent} />
        ) : value ? (
          <Feather name="check-circle" size={18} color="#16A34A" />
        ) : null}
      </View>

      {error && suggestions.length === 0 && !loading ? (
        <Text className="px-4 pb-3 text-[12px]" style={{ color: colors.accent }}>
          {error}
        </Text>
      ) : null}

      {/* suggestions */}
      {suggestions.length > 0 ? (
        <View style={{ borderTopWidth: 1, borderTopColor: colors.border }}>
          {suggestions.map((s, i) => (
            <Pressable
              key={s.id}
              onPress={() => selectSuggestion(s)}
              className="flex-row items-center px-4 py-3"
              style={{
                borderBottomWidth: i === suggestions.length - 1 ? 0 : 1,
                borderBottomColor: colors.border,
              }}
            >
              <View
                className="h-8 w-8 rounded-full items-center justify-center mr-3"
                style={{ backgroundColor: colors.chip }}
              >
                <Feather name="map-pin" size={14} color={colors.text} />
              </View>
              <View className="flex-1">
                <Text
                  className="font-bold text-[14px]"
                  style={{ color: colors.text }}
                  numberOfLines={1}
                >
                  {s.main}
                </Text>
                {s.secondary ? (
                  <Text
                    className="text-[12px]"
                    style={{ color: colors.muted }}
                    numberOfLines={1}
                  >
                    {s.secondary}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          ))}
        </View>
      ) : null}

      {/* current location button */}
      {!value && suggestions.length === 0 ? (
        <Pressable
          onPress={useCurrentLocation}
          disabled={locating}
          className="flex-row items-center px-4 py-3"
          style={{ borderTopWidth: 1, borderTopColor: colors.border }}
        >
          {locating ? (
            <ActivityIndicator size="small" color={colors.accent} />
          ) : (
            <MaterialCommunityIcons
              name="crosshairs-gps"
              size={18}
              color={colors.accent}
            />
          )}
          <Text
            className="ml-3 font-bold text-[13px]"
            style={{ color: colors.accent }}
          >
            Use my current location
          </Text>
        </Pressable>
      ) : null}

      {/* map preview with draggable pin (OpenStreetMap tiles) */}
      {value ? (
        <View style={{ borderTopWidth: 1, borderTopColor: colors.border }}>
          <View style={{ height: 170 }}>
            <MapView
              ref={mapRef}
              style={{ flex: 1 }}
              mapType={Platform.OS === 'android' ? 'none' : 'standard'}
              initialRegion={{
                latitude: value.latitude,
                longitude: value.longitude,
                latitudeDelta: 0.005,
                longitudeDelta: 0.005,
              }}
              toolbarEnabled={false}
            >
              <UrlTile
                urlTemplate={TILE_URL}
                maximumZ={19}
                flipY={false}
                zIndex={-1}
              />
              <Marker
                draggable
                coordinate={{
                  latitude: value.latitude,
                  longitude: value.longitude,
                }}
                pinColor={colors.accent}
                onDragEnd={(e) =>
                  onMarkerDragEnd(
                    e.nativeEvent.coordinate.latitude,
                    e.nativeEvent.coordinate.longitude
                  )
                }
              />
            </MapView>
          </View>
          <Text
            className="text-[11px] px-4 py-2.5"
            style={{ color: colors.muted }}
          >
            Drag the pin to fine-tune your exact entrance. © OpenStreetMap contributors
          </Text>
        </View>
      ) : null}
    </View>
  );
}