'use strict';

/**
 * visualization.js — Professional Cartographic Scale-Dependent Engine
 * Portland / Multnomah County School Infrastructure Dashboard
 * 
 * Visual hierarchy (descending priority):
 *   Schools > Rail/Highways > Districts/Streams > Basemap
 */

const Visualization = (() => {
    let _currentZoom = 11;

    function getViewLevel(zoom) {
        if (zoom <= 7)  return 'global';
        if (zoom <= 9)  return 'regional';
        if (zoom <= 11) return 'district';
        if (zoom <= 13) return 'local';
        return 'detail';
    }

    // ─────────────────────────────────────────────────────────────────────────
    // HIGHWAY STYLES
    // Hierarchy: FWY > HWY > BRG > local
    // Never brighter than schools
    // ─────────────────────────────────────────────────────────────────────────
    function getHighwayStyle(feature, zoom) {
        const ftype = Utils.classifyHighway(feature.properties?.FTYPE);
        let weight = 0, opacity = 0, color = '#8B6914', dashArray = null;

        if (ftype === 'freeway') {
            // Freeways: visible from zoom 8, warm amber
            color = '#B8821C';
            weight  = Utils.interpolateZoom(zoom, [[8,1.2],[10,1.8],[12,2.5],[14,3.5],[17,5.0]]);
            opacity = Utils.interpolateZoom(zoom, [[8,0.5],[10,0.65],[12,0.80],[14,0.90]]);

        } else if (ftype === 'highway') {
            // Primary highways: visible from zoom 9
            color = '#9A6E18';
            if (zoom >= 9) {
                weight  = Utils.interpolateZoom(zoom, [[9,0.8],[11,1.2],[13,2.0],[17,3.5]]);
                opacity = Utils.interpolateZoom(zoom, [[9,0.40],[11,0.55],[13,0.70]]);
            }

        } else if (ftype === 'bridge') {
            // Bridges: dashed, visible zoom 11+
            color = '#7a7a6a';
            if (zoom >= 11) {
                weight  = Utils.interpolateZoom(zoom, [[11,1.0],[13,1.8],[17,3.0]]);
                opacity = 0.60;
                dashArray = '5,4';
            }

        } else {
            // Local roads: very subtle, zoom 13+
            color = '#7A6010';
            if (zoom >= 13) {
                weight  = Utils.interpolateZoom(zoom, [[13,0.5],[15,1.0],[17,1.8]]);
                opacity = Utils.interpolateZoom(zoom, [[13,0.20],[15,0.35],[17,0.50]]);
            }
        }

        return { color, weight, opacity, dashArray, lineCap: 'round', lineJoin: 'round' };
    }

    // ─────────────────────────────────────────────────────────────────────────
    // STREAM STYLES — hydrography reference layer
    // Must be clearly recognizable as water without dominating
    // Muted blue, progressive with zoom
    // ─────────────────────────────────────────────────────────────────────────
    function getStreamStyle(feature, zoom) {
        // Hidden below zoom 9 (regional view keeps it clean)
        if (zoom < 9) {
            return { color: '#27587d', weight: 0, opacity: 0 };
        }

        const opacity = Utils.interpolateZoom(zoom, [
            [9,  0.10],
            [10, 0.15],
            [11, 0.20],
            [12, 0.25],
            [13, 0.30],
            [14, 0.35],
            [17, 0.45]
        ]);

        const weight = Utils.interpolateZoom(zoom, [
            [9,  0.3],
            [10, 0.4],
            [11, 0.5],
            [12, 0.7],
            [13, 0.9],
            [14, 1.1],
            [17, 1.4]
        ]);

        return {
            color: '#27587d',   // Even darker, less noticeable blue
            weight,
            opacity,
            lineCap: 'round',
            lineJoin: 'round'
        };
    }

    // ─────────────────────────────────────────────────────────────────────────
    // RAIL LINE STYLES — TriMet MAX line colors
    // ─────────────────────────────────────────────────────────────────────────
    function getRailLineStyle(feature, zoom) {
        const line = (feature.properties?.LINE || '').toLowerCase();
        let color = '#b794c8'; // default lavender

        if (line.includes('blue'))   color = '#4a9eda';
        else if (line.includes('green'))  color = '#4aaa5a';
        else if (line.includes('red'))    color = '#d05040';
        else if (line.includes('orange') || line.includes('yellow')) color = '#e5921a';

        const weight  = Utils.interpolateZoom(zoom, [[8,1.2],[10,1.8],[12,2.5],[14,3.2],[17,4.5]]);
        const opacity = Utils.interpolateZoom(zoom, [[8,0.55],[10,0.75],[12,0.90],[14,1.0]]);

        return {
            color,
            weight,
            opacity,
            dashArray: feature.properties?.TUNNEL ? '4,4' : null,
            lineCap: 'round'
        };
    }

    // ─────────────────────────────────────────────────────────────────────────
    // DISTRICT STYLES — administrative reference polygons
    // Very low fill, thin subtle boundary
    // ─────────────────────────────────────────────────────────────────────────
    function getDistrictStyle(feature, zoom) {
        // Hide at very low zoom (global view)
        if (zoom < 8) {
            return { color: '#8a9ba8', weight: 0, opacity: 0, fillOpacity: 0 };
        }

        const borderOpacity = Utils.interpolateZoom(zoom, [
            [8,  0.25],
            [10, 0.40],
            [11, 0.50],
            [12, 0.55],
            [14, 0.50]
        ]);

        const fillOpacity = Utils.interpolateZoom(zoom, [
            [8,  0.00],
            [10, 0.01],
            [12, 0.02],
            [14, 0.02]
        ]);

        const weight = Utils.interpolateZoom(zoom, [
            [8,  0.6],
            [10, 0.8],
            [11, 1.0],
            [12, 1.2],
            [14, 1.4],
            [17, 1.8]
        ]);

        return {
            color:       '#8a9ba8',
            weight,
            opacity:     borderOpacity,
            fillColor:   '#4a5568',
            fillOpacity,
            dashArray:   '6,5'
        };
    }

    function getDistrictHighlightStyle() {
        return {
            color:       '#60a5fa',
            weight:      2.0,
            opacity:     0.85,
            fillColor:   '#3b82f6',
            fillOpacity: 0.06,
            dashArray:   null
        };
    }

    // ─────────────────────────────────────────────────────────────────────────
    // SCHOOL MARKER SIZE
    // Schools are the PRIMARY thematic feature — always clearly visible
    // Small clean circles, progressively larger
    // ─────────────────────────────────────────────────────────────────────────
    function getSchoolMarkerSize(zoom) {
        const size = Math.round(Utils.interpolateZoom(zoom, [
            [8,  6],
            [9,  7],
            [10, 8],
            [11, 9],
            [12, 11],
            [13, 13],
            [14, 16],
            [15, 20],
            [16, 24],
            [17, 21]
        ]));
        return Math.max(5, size);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // LABEL POLICY
    // Never show all 158 labels simultaneously
    // ─────────────────────────────────────────────────────────────────────────
    function shouldShowSchoolLabels(zoom)   { return zoom >= 15; }
    function shouldShowDistrictLabels(zoom) { return zoom >= 11 && zoom <= 14; }
    function shouldShowStreamLabels(zoom)   { return zoom >= 17; }

    // ─────────────────────────────────────────────────────────────────────────
    // LAYER VISIBILITY BY ZOOM
    // ─────────────────────────────────────────────────────────────────────────
    function isLayerVisibleAtZoom(layerName, zoom) {
        if (layerName === 'RailStops')  return zoom >= 11;
        if (layerName === 'Streams')    return zoom >= 9;
        if (layerName === 'Districts')  return zoom >= 8;
        return true; // Highways, RailLines always visible
    }

    // ─────────────────────────────────────────────────────────────────────────
    // ZOOM CHANGE HANDLER
    // ─────────────────────────────────────────────────────────────────────────
    function onZoomChange(zoom) {
        _currentZoom = zoom;
        EventBus.emit('visualization:zoom', { zoom, viewLevel: getViewLevel(zoom) });
    }

    function getCurrentZoom() { return _currentZoom; }

    return {
        getHighwayStyle, getStreamStyle, getRailLineStyle,
        getDistrictStyle, getDistrictHighlightStyle,
        getSchoolMarkerSize, shouldShowSchoolLabels,
        shouldShowDistrictLabels, shouldShowStreamLabels,
        isLayerVisibleAtZoom, getViewLevel, onZoomChange, getCurrentZoom
    };
})();
