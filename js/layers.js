'use strict';

/**
 * layers.js — GeoJSON loading, layer registry, visibility management
 * Handles all 6 layers with error recovery and scale-dependent styling
 * School Infrastructure GIS Dashboard
 */

const LayersModule = (() => {

    // ── Data paths (relative to index.html) ───────────────────────────────────
    const DATA_PATH = 'json/';
    const LAYER_CONFIGS = [
        { id: 'Districts',  file: 'School Distric_JSO.geojson', label: 'School Districts', order: 1, icon: '🏫' },
        { id: 'Streams',    file: 'Streams_JSON.geojson',         label: 'Streams',          order: 2, icon: '〰' },
        { id: 'Highways',   file: 'Highways_JSON.geojson',        label: 'Highways',         order: 3, icon: '🛣' },
        { id: 'RailLines',  file: 'Light Rail LinToJSO.geojson',  label: 'Light Rail Lines', order: 4, icon: '🚆' },
        { id: 'RailStops',  file: 'Light Rail Sto_JSO.geojson',   label: 'Rail Stops',       order: 5, icon: '🚉' },
        { id: 'Schools',    file: 'Schools_JSON.geojson',          label: 'Schools',          order: 6, icon: '📚' }
    ];

    // ── Layer registry ────────────────────────────────────────────────────────
    const _registry = {};  // { id: { config, layer, geojson, visible } }

    // ── Map pane z-indices ────────────────────────────────────────────────────
    const PANES = {
        Districts:  { name: 'districtsPane',  z: 350 },
        Streams:    { name: 'streamsPane',    z: 360 },
        Highways:   { name: 'highwaysPane',   z: 370 },
        RailLines:  { name: 'railLinesPane',  z: 380 },
        RailStops:  { name: 'railStopsPane',  z: 390 },
        Schools:    { name: 'schoolsPane',    z: 400 }
    };

    /** Load all layers in order */
    async function loadAll() {
        const map = MapModule.getMap();

        // Create panes for z-ordering
        Object.values(PANES).forEach(({ name, z }) => {
            MapModule.createPane(name, z);
        });

        const promises = LAYER_CONFIGS.map(config => _loadLayer(config, map));
        const results = await Promise.allSettled(promises);

        results.forEach((result, i) => {
            const config = LAYER_CONFIGS[i];
            if (result.status === 'rejected') {
                console.error(`Failed to load ${config.id}:`, result.reason);
                _registry[config.id] = { config, layer: null, geojson: null, visible: true, error: true };
                EventBus.emit('layer:error', { id: config.id, error: result.reason });
            }
        });

        EventBus.emit('layers:loaded', _registry);
        return _registry;
    }

    /** Load a single layer */
    async function _loadLayer(config, map) {
        const url = DATA_PATH + encodeURIComponent(config.file);

        let geojson;
        try {
            const response = await fetch(url);
            if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            geojson = await response.json();
        } catch (err) {
            // Fallback: try without encoding for local file systems
            try {
                const response2 = await fetch(DATA_PATH + config.file);
                if (!response2.ok) throw err;
                geojson = await response2.json();
            } catch (_) {
                throw new Error(`Cannot load ${config.file}: ${err.message}`);
            }
        }

        if (!geojson || !geojson.features) {
            throw new Error(`Invalid GeoJSON in ${config.file}`);
        }

        const zoom = MapModule.getZoom();
        const pane = PANES[config.id]?.name;

        let layer;

        if (config.id === 'Schools') {
            // Schools are handled by SchoolsModule (clustering)
            _registry[config.id] = {
                config, layer: null, geojson, visible: true, error: false,
                count: geojson.features.length
            };
            EventBus.emit('layer:loaded', { id: config.id, geojson, count: geojson.features.length });
            return;
        }

        // ── Build GeoJSON layer ───────────────────────────────────────────────
        layer = L.geoJSON(geojson, {
            pane,
            style: (feature) => _getStyleFn(config.id)(feature, zoom),
            pointToLayer: (feature, latlng) => _createPointLayer(config.id, feature, latlng, pane),
            onEachFeature: (feature, leafletLayer) => {
                PopupModule.bindPopup(leafletLayer, feature, config.id);
            },
            filter: () => true // Never filter out features
        });

        layer.addTo(map);

        if (map.layerControl && config.id !== 'Schools') {
            map.layerControl.addOverlay(layer, config.label);
        }

        _registry[config.id] = {
            config, layer, geojson, visible: true, error: false,
            count: geojson.features.length
        };

        EventBus.emit('layer:loaded', { id: config.id, geojson, count: geojson.features.length });
    }

    /** Get the style function for a given layer ID */
    function _getStyleFn(id) {
        switch (id) {
            case 'Highways':  return Visualization.getHighwayStyle;
            case 'Streams':   return Visualization.getStreamStyle;
            case 'RailLines': return Visualization.getRailLineStyle;
            case 'Districts': return Visualization.getDistrictStyle;
            default:          return () => ({});
        }
    }

    /** Create point layers (for Rail Stops) */
    function _createPointLayer(id, feature, latlng, pane) {
        if (id === 'RailStops') {
            const zoom = MapModule.getZoom();
            // Determine line color from the stop's LINE attribute
            const line = (feature.properties?.LINE || '').toLowerCase();
            let railColor = '#b794c8'; // default lavender
            if (line.includes('blue'))  railColor = '#4a9eda';
            else if (line.includes('green')) railColor = '#4aaa5a';
            else if (line.includes('red'))   railColor = '#d05040';
            else if (line.includes('orange') || line.includes('yellow')) railColor = '#e5921a';

            return L.marker(latlng, {
                pane,
                icon: L.divIcon({
                    className: 'rail-stop-icon',
                    html: `<div style="
                        background: ${railColor};
                        border-radius: 50%;
                        width: 8px;
                        height: 8px;
                        border: 2px solid rgba(255,255,255,0.85);
                        box-shadow: 0 0 0 1px rgba(0,0,0,0.3);
                    "></div>`,
                    iconSize:   [8, 8],
                    iconAnchor: [4, 4]
                })
            });
        }
        return L.circleMarker(latlng, { pane, radius: 5 });
    }

    // ── Visibility Control ────────────────────────────────────────────────────

    /** Toggle a layer on/off (does not delete data) */
    function setVisibility(id, visible) {
        const entry = _registry[id];
        if (!entry) return;
        entry.visible = visible;

        const map = MapModule.getMap();
        const zoom = MapModule.getZoom();

        if (id === 'Schools') {
            // Delegate to SchoolsModule
            EventBus.emit('schools:visibility', visible);
        } else if (entry.layer) {
            const shouldBeVisible = visible && Visualization.isLayerVisibleAtZoom(id, zoom);
            if (shouldBeVisible && !map.hasLayer(entry.layer)) {
                entry.layer.addTo(map);
            } else if (!shouldBeVisible && map.hasLayer(entry.layer)) {
                map.removeLayer(entry.layer);
            }
        }

        EventBus.emit('layer:visibility', { id, visible });
    }

    /** Check if a layer is visible */
    function isVisible(id) {
        return _registry[id]?.visible ?? false;
    }

    /** Get all layers registry */
    function getAllLayers() { return _registry; }

    /** Get a single layer entry */
    function getLayer(id) { return _registry[id] || null; }

    /** Get GeoJSON data for a layer */
    function getGeoJSON(id) { return _registry[id]?.geojson || null; }

    /** Refresh style on zoom change (called by visualization.js) */
    function refreshStyles(zoom) {
        const map = MapModule.getMap();
        Object.entries(_registry).forEach(([id, entry]) => {
            if (id === 'Schools' || !entry.layer) return;

            // Check scale-dependent visibility
            const shouldBeVisible = entry.visible && Visualization.isLayerVisibleAtZoom(id, zoom);
            const isCurrentlyOnMap = map.hasLayer(entry.layer);
            
            if (shouldBeVisible && !isCurrentlyOnMap) {
                entry.layer.addTo(map);
            } else if (!shouldBeVisible && isCurrentlyOnMap) {
                map.removeLayer(entry.layer);
            }

            if (shouldBeVisible && typeof entry.layer.setStyle === 'function') {
                const fn = _getStyleFn(id);
                entry.layer.setStyle(f => fn(f, zoom));
            }
        });
    }

    /** Highlight a district polygon */
    function highlightDistrict(distName) {
        const entry = _registry['Districts'];
        if (!entry?.layer) return;
        entry.layer.eachLayer(lyr => {
            const dn = lyr.feature?.properties?.DISTNAME;
            const zoom = MapModule.getZoom();
            if (distName && dn && dn.toLowerCase() === distName.toLowerCase()) {
                lyr.setStyle(Visualization.getDistrictHighlightStyle());
            } else {
                lyr.setStyle(Visualization.getDistrictStyle(lyr.feature, zoom));
            }
        });
    }

    /** Reset all district highlights */
    function resetDistrictHighlights() {
        const entry = _registry['Districts'];
        if (!entry?.layer) return;
        const zoom = MapModule.getZoom();
        entry.layer.eachLayer(lyr => {
            lyr.setStyle(Visualization.getDistrictStyle(lyr.feature, zoom));
        });
    }

    return {
        loadAll, setVisibility, isVisible, getAllLayers, getLayer,
        getGeoJSON, refreshStyles, highlightDistrict, resetDistrictHighlights
    };
})();
