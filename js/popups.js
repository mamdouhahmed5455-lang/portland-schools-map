'use strict';

/**
 * popups.js — Dynamic popup and tooltip builders
 * All attribute display uses Object.entries(feature.properties) — no hardcoded fields.
 * School Infrastructure GIS Dashboard
 */

const PopupModule = (() => {

    // ── Field display priority for schools (order they appear in popup) ──────
    const SCHOOL_FIELD_ORDER = [
        'NAME', 'LEVEL', 'GRADE', 'TYPE', 'DISTRICT', 'DIST_NO',
        'ADDRESS', 'CITY', 'STATE', 'ZIPCODE', 'PHONE',
        'SCHOOL_ID', 'OBJECTID', 'COUNTY', 'PRIMARYUSE', 'UPDATED'
    ];

    // ── Fields to skip (internal/technical) ──────────────────────────────────
    const SKIP_FIELDS = new Set([
        'SCHINSTID', 'DISTINSTID', 'NCESSCHID', 'NCESDISTID',
        'SITE_ID', 'ZIP4', 'ADDRESS2', 'LEVEL_NO'
    ]);

    /** Build a sorted property list for schools */
    function sortSchoolProperties(props) {
        const ordered = [];
        const remaining = new Set(Object.keys(props));

        // Add in priority order first
        SCHOOL_FIELD_ORDER.forEach(key => {
            if (key in props && !SKIP_FIELDS.has(key)) {
                ordered.push([key, props[key]]);
                remaining.delete(key);
            }
        });

        // Append remaining fields (not in priority list, not skipped)
        remaining.forEach(key => {
            if (!SKIP_FIELDS.has(key)) {
                ordered.push([key, props[key]]);
            }
        });

        return ordered;
    }

    /** Build a compact tooltip HTML for any feature */
    function buildTooltip(feature, layerName) {
        const props = feature.properties || {};
        let content = '';

        if (layerName === 'Schools') {
            const name  = props.NAME  || '—';
            const level = props.LEVEL || '';
            const lcolor = Utils.getLevelColor(level);
            content = `<div class="tooltip-school">
                <strong>${Utils.sanitize(name)}</strong>
                ${level ? `<div class="tooltip-school-level" style="color:${lcolor};margin-top:2px;font-size:10px;font-weight:400;">${Utils.sanitize(level)}</div>` : ''}
            </div>`;
        } else if (layerName === 'RailStops') {
            content = `
                <div class="tooltip-generic">
                    <strong>🚉 ${Utils.sanitize(props.STATION || '—')}</strong><br>
                    <span>${Utils.sanitize(props.LINE || '—')}</span>
                </div>`;
        } else if (layerName === 'Highways') {
            const name = props.STREETNAME ? (props.PREFIX?.trim() ? `${props.PREFIX} ${props.STREETNAME}` : props.STREETNAME) : '—';
            const ftype = Utils.classifyHighway(props.FTYPE).toUpperCase();
            content = `
                <div class="tooltip-generic">
                    <strong>🛣 ${Utils.sanitize(name)}</strong><br>
                    <span>${ftype}</span>
                </div>`;
        } else if (layerName === 'Streams') {
            content = `
                <div class="tooltip-generic">
                    <strong>〰 ${Utils.sanitize(props.NAME || 'Unnamed Stream')}</strong>
                </div>`;
        } else if (layerName === 'RailLines') {
            content = `
                <div class="tooltip-generic">
                    <strong>🚆 ${Utils.sanitize(props.LINE || '—')}</strong><br>
                    <span>${Utils.sanitize(props.STATUS || '—')}</span>
                </div>`;
        } else if (layerName === 'Districts') {
            content = `
                <div class="tooltip-generic">
                    <strong>🏫 ${Utils.sanitize(props.DISTNAME || '—')}</strong><br>
                    <span>District No. ${Utils.sanitize(String(props.DISTNO || '—'))}</span>
                </div>`;
        } else {
            // Fallback generic tooltip
            const first = Object.entries(props).slice(0, 2);
            content = `<div class="tooltip-generic">${first.map(([k, v]) => `<span><b>${Utils.sanitize(Utils.formatFieldLabel(k))}</b>: ${Utils.sanitize(Utils.formatFieldValue(k, v))}</span>`).join('<br>')}</div>`;
        }

        return content;
    }

    /** Build a full popup HTML for a school feature */
    function buildSchoolPopup(feature) {
        const props = feature.properties || {};
        const name  = props.NAME || 'Unknown School';
        const level = props.LEVEL || '';
        const color = Utils.getLevelColor(level);
        const coords = feature.geometry?.coordinates;
        const lat = coords ? coords[1] : null;
        const lng = coords ? coords[0] : null;

        // ── Priority fields to show in popup (only if value exists) ──────────
        const PRIORITY_FIELDS = [
            { key: 'LEVEL',      label: 'Level'      },
            { key: 'TYPE',       label: 'Type'        },
            { key: 'DISTRICT',   label: 'District'    },
            { key: 'ADDRESS',    label: 'Address'     },
            { key: 'CITY',       label: 'City'        },
            { key: 'ZIPCODE',    label: 'ZIP Code'    },
            { key: 'PHONE',      label: 'Phone'       },
            { key: 'GRADE',      label: 'Grades'      },
            { key: 'COUNTY',     label: 'County'      },
        ];

        const rows = PRIORITY_FIELDS
            .filter(({ key }) => props[key] !== undefined && props[key] !== null && props[key] !== '')
            .map(({ key, label }) => {
                const val = Utils.formatFieldValue(key, props[key]);
                return `<div class="spopup-row">
                    <span class="spopup-label">${Utils.sanitize(label)}</span>
                    <span class="spopup-value">${Utils.sanitize(val)}</span>
                </div>`;
            }).join('');

        const coordsStr = lat !== null
            ? `${lat.toFixed(5)}°N, ${Math.abs(lng).toFixed(5)}°W`
            : null;

        return `
        <div class="school-popup-v2">
            <div class="spopup-header" style="border-left:4px solid ${color}">
                <div class="spopup-name">${Utils.sanitize(name)}</div>
                ${level ? `<span class="spopup-badge" style="background:${color}18;color:${color};border:1px solid ${color}40">${Utils.sanitize(level)}</span>` : ''}
            </div>
            <div class="spopup-body">
                ${rows || '<div class="spopup-no-data">No attributes available</div>'}
                ${coordsStr ? `<div class="spopup-coords">📍 ${coordsStr}</div>` : ''}
            </div>
            <div class="spopup-actions">
                ${lat !== null ? `<button class="spopup-btn spopup-btn-primary" onclick="PopupModule.zoomToCoords(${lat},${lng})">
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/><path d="M11 8v6m-3-3h6"/></svg>
                    Zoom to School
                </button>` : ''}
                ${lat !== null ? `<button class="spopup-btn" onclick="PopupModule.copyCoords(${lat},${lng})">
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>
                    Copy Coords
                </button>` : ''}
            </div>
        </div>`;
    }

    /** Build a generic popup for any non-school layer */
    function buildGenericPopup(feature, layerName) {
        const props = feature.properties || {};
        const coords = feature.geometry?.coordinates;

        let title = '';
        if (layerName === 'RailStops')   title = `🚉 ${props.STATION || 'Rail Stop'}`;
        else if (layerName === 'Highways')  title = `🛣 ${props.PREFIX?.trim() ? props.PREFIX + ' ' : ''}${props.STREETNAME || 'Highway'}`;
        else if (layerName === 'Streams')   title = `〰 ${props.NAME || 'Stream'}`;
        else if (layerName === 'RailLines') title = `🚆 ${props.LINE || 'Rail Line'}`;
        else if (layerName === 'Districts') title = `🏫 ${props.DISTNAME || 'School District'}`;
        else title = layerName;

        const tableRows = Object.entries(props).map(([key, value]) => {
            return `<tr>
                <td class="popup-key">${Utils.sanitize(Utils.formatFieldLabel(key))}</td>
                <td class="popup-val">${Utils.sanitize(Utils.formatFieldValue(key, value))}</td>
            </tr>`;
        }).join('');

        // Coords for point features
        let coordsRow = '';
        if (coords && !Array.isArray(coords[0])) {
            const lat = coords[1], lng = coords[0];
            coordsRow = `<div class="popup-actions">
                <button class="popup-btn" onclick="PopupModule.copyCoords(${lat},${lng})">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>
                    Copy Coords
                </button>
            </div>`;
        }

        return `
        <div class="generic-popup">
            <div class="popup-header popup-header-generic">
                <h3 class="popup-title">${Utils.sanitize(title)}</h3>
                <div class="popup-layer-tag">${Utils.sanitize(layerName)}</div>
            </div>
            <div class="popup-body">
                <table class="popup-table">
                    <tbody>${tableRows}</tbody>
                </table>
            </div>
            ${coordsRow}
        </div>`;
    }

    /** Bind popup and tooltip to a Leaflet layer */
    function bindPopup(leafletLayer, feature, layerName) {
        const isSchool = layerName === 'Schools';

        // Tooltip on hover
        leafletLayer.bindTooltip(buildTooltip(feature, layerName), {
            permanent: false,
            direction: 'top',
            offset: [0, -10],
            className: 'gis-tooltip',
            opacity: 1
        });

        // Popup on click
        const popupContent = isSchool
            ? buildSchoolPopup(feature)
            : buildGenericPopup(feature, layerName);

        leafletLayer.bindPopup(popupContent, {
            maxWidth: 360,
            minWidth: 280,
            className: `gis-popup ${isSchool ? 'school-popup-wrap' : 'generic-popup-wrap'}`,
            closeButton: true,
            autoPan: true,
            autoPanPaddingTopLeft: [60, 60],
            autoPanPaddingBottomRight: [60, 60]
        });
    }

    /** Public action: zoom to coords from popup button */
    function zoomToCoords(lat, lng) {
        MapModule.flyTo(lat, lng, 16);
    }

    /** Public action: copy coordinates from popup button */
    function copyCoords(lat, lng) {
        Utils.copyToClipboard(`${lat.toFixed(6)}, ${lng.toFixed(6)}`);
    }

    /** Open popup for a school feature programmatically */
    function openSchoolPopup(marker, feature) {
        if (!marker) return;
        const content = buildSchoolPopup(feature);
        marker.setPopupContent(content);
        marker.openPopup();
    }

    return {
        buildTooltip, buildSchoolPopup, buildGenericPopup,
        bindPopup, zoomToCoords, copyCoords, openSchoolPopup
    };
})();
