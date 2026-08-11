'use strict';

/**
 * schools.js — Independent School Visualization Engine
 * Maintains all 158 schools loaded on map at all times without numbered cluster bubbles.
 * Provides independent controls for Represent By, Color By, Size By, and Labels.
 * School Infrastructure GIS Dashboard
 */

const SchoolsModule = (() => {

    let _layerGroup = null;
    let _allMarkers = [];      // { marker, feature, active }
    let _selectedMarker = null;
    let _searchedMarker = null;
    let _geojson = null;
    let _currentFilter = null;  // set of active OBJECTID values (null = show all)

    // ── Independent Visualization Controls State ─────────────────────────────
    let _visRepresent = 'single';   // 'single' | 'level' | 'type' | 'district'
    let _visColor     = 'level';    // 'single' | 'level' | 'type' | 'district'
    let _visSize      = 'fixed';    // 'fixed'  | 'level' | 'type' | 'attribute'
    let _visLabel     = 'none';     // 'none'   | 'name'  | 'level'| 'district'

    // ─────────────────────────────────────────────────────────────────────────
    // SVG ICON SHAPE BUILDERS
    // ─────────────────────────────────────────────────────────────────────────
    function _svgSchoolBuilding(color, size, selected) {
        const s = size;
        const stroke = selected ? '#ffffff' : 'rgba(0,0,0,0.7)';
        const sw = selected ? 2 : 1;
        const opacity = selected ? 1 : 0.95;
        // Professional school building vector
        return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" style="opacity:${opacity};">
            <path d="M12 2L1 10h3v12h16V10h3L12 2zm0 3.3L19.3 10H4.7L12 5.3z" fill="${color}" stroke="${stroke}" stroke-width="${sw}"/>
            <path d="M10 14h4v8h-4v-8z" fill="${color}" stroke="${stroke}" stroke-width="${sw}"/>
            <rect x="6" y="12" width="3" height="3" fill="#fff" opacity="0.8"/>
            <rect x="15" y="12" width="3" height="3" fill="#fff" opacity="0.8"/>
            <rect x="6" y="17" width="3" height="3" fill="#fff" opacity="0.8"/>
            <rect x="15" y="17" width="3" height="3" fill="#fff" opacity="0.8"/>
        </svg>`;
    }

    /** Render a shape SVG based on scale */
    function _renderShapeSvg(isSmallScale, color, size, selected) {
        return _svgSchoolBuilding(color, size, selected);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // FEATURE MATRIX CALCULATORS (Color, Shape, Size, Label)
    // ─────────────────────────────────────────────────────────────────────────
    function _calculateColor(feature, selected) {
        if (selected) return '#f97316'; // Highlight orange when selected
        const props = feature.properties || {};

        if (_visColor === 'single') {
            return '#38bdf8'; // Light Blue
        } else if (_visColor === 'type') {
            return (props.TYPE === 'Public') ? '#60a5fa' : '#fbbf24';
        } else if (_visColor === 'district') {
            return Utils.getDistrictColor(props.DISTRICT);
        } else {
            // 'level'
            return Utils.getLevelColor(props.LEVEL);
        }
    }

    function _calculateShape(feature) {
        // Unused in cartographic building-only mode, but kept for compatibility
        return 'building';
    }

    function _calculateSize(feature, baseSize, selected) {
        let size = baseSize;
        const props = feature.properties || {};

        if (_visSize === 'level') {
            const lvl = (props.LEVEL || '').toLowerCase();
            if (lvl.includes('high') || lvl.includes('college')) size = Math.round(baseSize * 1.3);
            else if (lvl.includes('middle') || lvl.includes('junior')) size = Math.round(baseSize * 1.15);
            else if (lvl.includes('elementary')) size = baseSize;
            else size = Math.max(10, Math.round(baseSize * 0.85));
        } else if (_visSize === 'type') {
            size = (props.TYPE === 'Public') ? Math.round(baseSize * 1.1) : Math.round(baseSize * 0.9);
        }

        // Apply Headstart size reduction when visual representing level
        if (_visRepresent === 'level') {
            const lvl = (props.LEVEL || '').trim();
            if (lvl === 'Headstart') {
                size = Math.max(8, Math.round(size * 0.7));
            }
        }

        if (selected) size += 8;
        return size;
    }

    function _calculateLabelText(feature) {
        const props = feature.properties || {};

        if (_visLabel === 'name') {
            return props.NAME || '';
        } else if (_visLabel === 'level') {
            return props.LEVEL || '';
        } else if (_visLabel === 'district') {
            return (props.DISTRICT && props.DISTRICT.trim()) ? props.DISTRICT : 'No District';
        }
        return ''; // 'none'
    }

    // ─────────────────────────────────────────────────────────────────────────
    // ICON FACTORY
    // ─────────────────────────────────────────────────────────────────────────
    function _createIcon(feature, baseSize, selected = false, forceLabel = false, active = true) {
        const color = _calculateColor(feature, selected);
        
        const zoom = MapModule.getZoom ? MapModule.getZoom() : 13;
        const isSmallScale = zoom <= 12;
        
        let size;
        if (isSmallScale) {
            size = selected ? 20 : 14;
        } else {
            size = _calculateSize(feature, baseSize, selected);
            // Boost building size slightly to make it legible
            size = Math.max(size, 20);
            if (selected) size += 4;
        }

        const labelText = _calculateLabelText(feature);

        const svgHtml = _renderShapeSvg(isSmallScale, color, size, selected);

        // Halo for selected marker
        let haloHtml = '';
        if (selected) {
            haloHtml = `<div style="position:absolute; top:-4px; left:-4px; width:${size+8}px; height:${size+8}px; border-radius:50%; border:2px solid ${color}; opacity:0.8; pointer-events:none; box-shadow: 0 0 10px ${color};"></div>`;
        }

        // Label policy: ONLY show labels when selected, searched or zoom >= 15
        let labelHtml = '';
        const showLabel = (labelText.length > 0) && (forceLabel || selected || zoom >= 15);

        if (showLabel && labelText && !isSmallScale) {
            const labelBg     = selected ? 'rgba(10,15,30,0.96)' : 'rgba(10,15,30,0.88)';
            const labelBorder = selected ? `1px solid ${color}` : '1px solid rgba(255,255,255,0.12)';
            const labelFw     = selected ? '600' : '500';
            labelHtml = `<div style="position:absolute; left:${size + 5}px; top:50%; transform:translateY(-50%); color:#f1f5f9; background:${labelBg}; border:${labelBorder}; border-radius:3px; padding:2px 6px; font-size:10px; font-weight:${labelFw}; white-space:nowrap; box-shadow:0 2px 5px rgba(0,0,0,0.3); pointer-events:none; line-height:1.4;">${Utils.sanitize(labelText)}</div>`;
        }

        const hs = Math.ceil(size / 2);
        return L.divIcon({
            html: `<div style="position:relative; display:flex; align-items:center; justify-content:center; width:${size}px; height:${size}px;">${haloHtml}${svgHtml}${labelHtml}</div>`,
            className: `school-icon${selected ? ' school-icon-selected' : ''}`,
            iconSize: [size, size],
            iconAnchor: [hs, hs],
            popupAnchor: [0, -(hs + 4)],
            tooltipAnchor: [hs + 2, 0]
        });
    }

    // ─────────────────────────────────────────────────────────────────────────
    // INIT — called when school GeoJSON is ready
    // ─────────────────────────────────────────────────────────────────────────
    function init(geojson) {
        _geojson = geojson;
        const map = MapModule.getMap();

        // Create marker cluster group
        _layerGroup = L.markerClusterGroup({
            showCoverageOnHover: false,
            maxClusterRadius: 35,
            disableClusteringAtZoom: 13,
            spiderfyOnMaxZoom: true,
            iconCreateFunction: function(cluster) {
                const count = cluster.getChildCount();
                return L.divIcon({
                    html: `<div class="school-cluster"><span>${count}</span></div>`,
                    className: 'school-cluster-wrap',
                    iconSize: [20, 20],
                    iconAnchor: [10, 10]
                });
            }
        });

        _buildMarkers(geojson.features);
        _layerGroup.addTo(map);

        if (map.layerControl) {
            map.layerControl.addOverlay(_layerGroup, "Schools");
        }

        // Listen to events
        EventBus.on('schools:visibility', (visible) => {
            if (visible && !map.hasLayer(_layerGroup)) _layerGroup.addTo(map);
            else if (!visible && map.hasLayer(_layerGroup)) map.removeLayer(_layerGroup);
        });

        EventBus.on('visualization:zoom', ({ zoom }) => {
            _updateMarkersForZoom(zoom);
        });
    }

    /** Build all markers from features array */
    function _buildMarkers(features) {
        if (!_layerGroup) return;
        _layerGroup.clearLayers();
        _allMarkers = [];

        const zoom = MapModule.getZoom();
        const baseSize = Visualization.getSchoolMarkerSize(zoom);

        features.forEach(feature => {
            if (!feature.geometry?.coordinates) return;
            const [lng, lat] = feature.geometry.coordinates;
            const icon = _createIcon(feature, baseSize, false, false);

            const marker = L.marker([lat, lng], { icon, pane: 'schoolsPane' });

            // Bind dynamic popup and hover tooltip (School Name ONLY on hover)
            PopupModule.bindPopup(marker, feature, 'Schools');

            marker.on('click', () => {
                _onSchoolClick(marker, feature);
            });

            _layerGroup.addLayer(marker);
            _allMarkers.push({ marker, feature, active: true });
        });
    }

    function _onSchoolClick(marker, feature) {
        _selectMarker(marker, feature);
        EventBus.emit('school:selected', { feature, marker });
    }

    /** Select a marker visually — always shows label and halo */
    function _selectMarker(marker, feature, openPopup = true) {
        if (_selectedMarker && _selectedMarker !== marker) {
            _deselectMarker(_selectedMarker);
        }

        _selectedMarker = marker;
        const baseSize = Visualization.getSchoolMarkerSize(MapModule.getZoom());
        marker.setIcon(_createIcon(feature, baseSize, true, true));
        marker.setZIndexOffset(9999);

        if (openPopup) {
            setTimeout(() => { try { marker.openPopup(); } catch (_) {} }, 100);
        }
    }

    function _deselectMarker(marker) {
        if (!marker) return;
        const entry = _allMarkers.find(m => m.marker === marker);
        if (entry) {
            const baseSize = Visualization.getSchoolMarkerSize(MapModule.getZoom());
            marker.setIcon(_createIcon(entry.feature, baseSize, false, false));
            marker.setZIndexOffset(0);
        }
    }

    /** Refresh all markers styling when zoom or visualization parameters change */
    function _updateAllMarkers() {
        const zoom = MapModule.getZoom();
        const baseSize = Visualization.getSchoolMarkerSize(zoom);

        _allMarkers.forEach(({ marker, feature }) => {
            const isSelected = marker === _selectedMarker;
            const isSearched = marker === _searchedMarker;
            const forceLabel = isSelected || isSearched;
            const active = true; // all markers are active; adjust if needed
            marker.setIcon(_createIcon(feature, baseSize, isSelected, forceLabel, active));
        });
    }

    function _updateMarkersForZoom(zoom) {
        _updateAllMarkers();
    }

    // ─────────────────────────────────────────────────────────────────────────
    // FILTER / HIGHLIGHT
    // ─────────────────────────────────────────────────────────────────────────
    function applyFilter(features) {
        if (!features) { resetFilter(); return; }

        // Build a fast lookup Set of active OBJECTIDs
        const activeIds = new Set(features.map(f => f.properties?.OBJECTID));
        _currentFilter = activeIds;

        // With MarkerClusterGroup, we must clear and re-add to properly update clusters
        _layerGroup.clearLayers();
        const activeMarkers = _allMarkers
            .filter(m => activeIds.has(m.feature.properties?.OBJECTID))
            .map(m => m.marker);
        _layerGroup.addLayers(activeMarkers);
    }

    /**
     * resetFilter — shows all 158 markers.
     */
    function resetFilter() {
        _currentFilter = null;
        if (!_layerGroup) return;
        _layerGroup.clearLayers();
        _layerGroup.addLayers(_allMarkers.map(m => m.marker));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // ZOOM-TO / FIND SCHOOL
    // ─────────────────────────────────────────────────────────────────────────
    function zoomToSchool(feature) {
        if (!feature?.geometry?.coordinates) return;
        const [lng, lat] = feature.geometry.coordinates;

        const currentZoom = MapModule.getZoom();
        const targetZoom = Math.max(currentZoom, 15);

        MapModule.flyTo(lat, lng, targetZoom);

        setTimeout(() => {
            const entry = _allMarkers.find(m => {
                const mp = m.feature.properties;
                const fp = feature.properties;
                return mp.OBJECTID === fp.OBJECTID || mp.SCHOOL_ID === fp.SCHOOL_ID;
            });
            if (entry) {
                _selectMarker(entry.marker, entry.feature, true);
            }
        }, 1200);
    }

    function findByObjectId(objectId) {
        return _allMarkers.find(m => m.feature.properties.OBJECTID === objectId);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // INDEPENDENT VISUALIZATION CONTROL SETTERS
    // ─────────────────────────────────────────────────────────────────────────
    function setVisRepresent(val) {
        if (!['single', 'level', 'type', 'district'].includes(val)) return;
        _visRepresent = val;
        _updateAllMarkers();
        EventBus.emit('vis:changed', getVisState());
    }

    function setVisColor(val) {
        if (!['single', 'level', 'type', 'district'].includes(val)) return;
        _visColor = val;
        _updateAllMarkers();
        EventBus.emit('vis:changed', getVisState());
    }

    function setVisSize(val) {
        if (!['fixed', 'level', 'type', 'attribute'].includes(val)) return;
        _visSize = val;
        _updateAllMarkers();
        EventBus.emit('vis:changed', getVisState());
    }

    function setVisLabel(val) {
        if (!['none', 'name', 'level', 'district'].includes(val)) return;
        _visLabel = val;
        _updateAllMarkers();
        EventBus.emit('vis:changed', getVisState());
    }

    function getVisState() {
        return {
            represent: _visRepresent,
            color:     _visColor,
            size:      _visSize,
            label:     _visLabel
        };
    }

    // Legacy compatibility method
    function setSymbology(mode) {
        if (mode === 'single') {
            setVisRepresent('single');
            setVisColor('single');
        } else if (mode === 'categorized') {
            setVisRepresent('single');
            setVisColor('level');
        } else if (mode === 'rule-based') {
            setVisRepresent('single');
            setVisColor('type');
        }
    }

    function getSymbology() { return _visColor; }
    function getGeojson() { return _geojson; }

    function getAllFeatures() {
        return _allMarkers.map(m => m.feature);
    }

    function getActiveFeatures() {
        return _allMarkers
            .filter(m => m.marker._active !== false)
            .map(m => m.feature);
    }

    function deselectAll() {
        if (_selectedMarker) {
            _deselectMarker(_selectedMarker);
            _selectedMarker = null;
        }
    }

    function setSearchedMarker(marker) {
        if (_searchedMarker && _searchedMarker !== marker) {
            const entry = _allMarkers.find(m => m.marker === _searchedMarker);
            if (entry) {
                const baseSize = Visualization.getSchoolMarkerSize(MapModule.getZoom());
                _searchedMarker.setIcon(_createIcon(entry.feature, baseSize, false, false));
            }
        }
        _searchedMarker = marker;
    }

    function getBoundsOfFeatures(features) {
        if (!features || !features.length) return null;
        let minLat = Infinity, minLng = Infinity, maxLat = -Infinity, maxLng = -Infinity;
        features.forEach(f => {
            if (!f.geometry?.coordinates) return;
            const [lng, lat] = f.geometry.coordinates;
            if (lat < minLat) minLat = lat;
            if (lat > maxLat) maxLat = lat;
            if (lng < minLng) minLng = lng;
            if (lng > maxLng) maxLng = lng;
        });
        return [[minLat, minLng], [maxLat, maxLng]];
    }

    return {
        init, applyFilter, resetFilter, setSymbology, getSymbology,
        setVisRepresent, setVisColor, setVisSize, setVisLabel, getVisState,
        zoomToSchool, findByObjectId, getAllFeatures, getActiveFeatures,
        getGeojson, deselectAll, setSearchedMarker, getBoundsOfFeatures,
        renderShapeSvg: _renderShapeSvg
    };
})();
