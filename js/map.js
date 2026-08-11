'use strict';

/**
 * map.js — Leaflet map initialization, basemap, scale, coordinates
 * School Infrastructure GIS Dashboard
 */

const MapModule = (() => {
    let _map = null;

    /** Initialize the Leaflet map */
    function init() {
        _map = L.map('map', {
            center: [45.52, -122.60],  // Portland center — will be overridden by fitToSchools
            zoom: 9,
            minZoom: 7,
            maxZoom: 19,
            zoomControl: false,
            attributionControl: false,
            preferCanvas: false,
            fullscreenControl: true,
            fullscreenControlOptions: { position: 'topright' }
        });

        // ── Basemaps ────────────────────────────────────────────────────────
        const darkBasemap = L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_nolabels/{z}/{x}/{y}{r}.png', {
            subdomains: 'abcd', maxZoom: 20, className: 'quiet-basemap'
        });
        
        const darkLabels = L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_only_labels/{z}/{x}/{y}{r}.png', {
            subdomains: 'abcd', maxZoom: 20, className: 'quiet-labels'
        });

        const lightBasemap = L.tileLayer('https://{s}.basemaps.cartocdn.com/light_nolabels/{z}/{x}/{y}{r}.png', {
            subdomains: 'abcd', maxZoom: 20
        });

        const lightLabels = L.tileLayer('https://{s}.basemaps.cartocdn.com/light_only_labels/{z}/{x}/{y}{r}.png', {
            subdomains: 'abcd', maxZoom: 20
        });

        const satelliteBasemap = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
            maxZoom: 19
        });

        // Group base + labels for standard dark/light
        const darkGroup = L.layerGroup([darkBasemap, darkLabels]);
        const lightGroup = L.layerGroup([lightBasemap, lightLabels]);

        // Default to dark
        darkGroup.addTo(_map);

        const baseMaps = {
            "Dark Gray (Carto)": darkGroup,
            "Light Gray (Carto)": lightGroup,
            "Satellite (Esri)": satelliteBasemap
        };

        // Add standard layer control for basemaps (topright)
        const layerControl = L.control.layers(baseMaps, {}, { position: 'topright' }).addTo(_map);
        // Expose layerControl to add overlay layers later
        _map.layerControl = layerControl;
        // ── Custom attribution in footer ─────────────────────────────────────
        const attrEl = document.getElementById('map-attribution');
        if (attrEl) {
            attrEl.innerHTML = '© <a href="https://openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> contributors © <a href="https://carto.com/attributions" target="_blank">CARTO</a> | CartoDB DarkMatter';
        }

        // ── Zoom control (topright) ──────────────────────────────────────────
        L.control.zoom({ position: 'topright' }).addTo(_map);

        // ── Home / Default Extent Control ────────────────────────────────────
        const homeControl = L.control({ position: 'topright' });
        homeControl.onAdd = function(map) {
            const btn = L.DomUtil.create('button', 'leaflet-bar leaflet-control leaflet-control-custom');
            btn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>';
            btn.title = "Default Map View";
            btn.style.width = '34px';
            btn.style.height = '34px';
            btn.style.backgroundColor = '#fff';
            btn.style.cursor = 'pointer';
            btn.style.borderBottom = '1px solid #ccc';
            
            L.DomEvent.on(btn, 'click', function(e) {
                L.DomEvent.stopPropagation(e);
                const btn2 = document.getElementById('reset-view');
                if (btn2) btn2.click(); // trigger existing reset logic
            });
            return btn;
        };
        homeControl.addTo(_map);

        // ── Scale bar ────────────────────────────────────────────────────────
        L.control.scale({
            position: 'bottomright',
            metric: true,
            imperial: false,
            maxWidth: 150
        }).addTo(_map);

        // ── Mouse coordinate tracking ────────────────────────────────────────
        _map.on('mousemove', (e) => {
            const el = document.getElementById('coord-display');
            if (el) el.textContent = Utils.formatCoords(e.latlng.lat, e.latlng.lng);
        });

        _map.on('mouseout', () => {
            const el = document.getElementById('coord-display');
            if (el) el.textContent = '—';
        });

        // ── Zoom change events ───────────────────────────────────────────────
        _map.on('zoomend', _onZoomChange);
        _map.on('moveend', _onMoveEnd);

        // Initial display update
        _updateStatusBar();

        return _map;
    }

    function _onZoomChange() {
        _updateStatusBar();
        EventBus.emit('zoom:change', _map.getZoom());
    }

    function _onMoveEnd() {
        EventBus.emit('map:moveend', {
            zoom: _map.getZoom(),
            bounds: _map.getBounds(),
            center: _map.getCenter()
        });
    }

    function _updateStatusBar() {
        const zoom = _map.getZoom();

        const zoomEl = document.getElementById('zoom-display');
        if (zoomEl) zoomEl.textContent = `Zoom ${zoom}`;

        const scaleEl = document.getElementById('scale-display');
        if (scaleEl) scaleEl.textContent = Utils.formatScale(zoom);

        // Update zoom level indicator class for scale-level label
        const levelEl = document.getElementById('view-level');
        if (levelEl) {
            if (zoom <= 10)      levelEl.textContent = 'Regional View';
            else if (zoom <= 12) levelEl.textContent = 'District View';
            else if (zoom <= 14) levelEl.textContent = 'Local View';
            else                 levelEl.textContent = 'Detail View';
        }
    }

    /** Fit map to the bounding box of given features with padding */
    function fitToFeatures(features) {
        if (!features || !features.length) return;
        let minLat = Infinity, minLng = Infinity, maxLat = -Infinity, maxLng = -Infinity;
        features.forEach(f => {
            if (!f.geometry?.coordinates) return;
            const [lng, lat] = f.geometry.coordinates;
            if (lat < minLat) minLat = lat;
            if (lat > maxLat) maxLat = lat;
            if (lng < minLng) minLng = lng;
            if (lng > maxLng) maxLng = lng;
        });
        if (!isFinite(minLat)) return;
        
        _map.fitBounds(
            [[minLat, minLng], [maxLat, maxLng]],
            { maxZoom: 13, animate: false, padding: [60, 60] }
        );
    }

    /** Smooth fly to a lat/lng point */
    function flyTo(lat, lng, zoom = 15) {
        _map.flyTo([lat, lng], zoom, { duration: 1.0, easeLinearity: 0.3 });
    }

    /** Fit bounds with padding */
    function fitBounds(bounds, options = {}) {
        _map.fitBounds(bounds, { padding: [60, 60], maxZoom: 14, ...options });
    }

    /** Fit the map to show all features in a layer */
    function fitToLayer(geojsonLayer) {
        try {
            const bounds = geojsonLayer.getBounds();
            if (bounds.isValid()) _map.fitBounds(bounds, { padding: [60, 60] });
        } catch (_) {}
    }

    /** Get the current map instance */
    function getMap() { return _map; }

    /** Get current zoom level */
    function getZoom() { return _map ? _map.getZoom() : 11; }

    /** Reset map to initial view */
    function resetView() {
        _map.flyTo([45.515, -122.48], 12.5, { duration: 1.2 });
    }

    /** Add a pane (z-order layer) */
    function createPane(name, zIndex) {
        if (!_map.getPane(name)) {
            const pane = _map.createPane(name);
            pane.style.zIndex = zIndex;
        }
    }

    /** Capture map screenshot as PNG download */
    function exportPNG() {
        Utils.showNotification('Screenshot requires html2canvas library. Use browser Print → Save as PDF instead.', 'info', 5000);
    }

    return { init, getMap, getZoom, flyTo, fitBounds, fitToLayer, fitToFeatures, resetView, createPane, exportPNG };
})();
