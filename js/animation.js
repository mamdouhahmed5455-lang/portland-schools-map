'use strict';

/**
 * animation.js — Cinematic GIS Opening Animation
 * Progressively zooms from Earth to the target study area.
 * Keeps existing dashboard functionality completely intact.
 */

const AnimationModule = (() => {
    let _map = null;
    let _skipBtn = null;
    let _hasRun = false;
    let _targetBounds = null;
    let _isAnimating = false;
    let _timeoutIds = [];

    function init(map) {
        _map = map;
        
        // Ensure animation only runs once per session/load
        if (sessionStorage.getItem('gis_animation_played')) {
            _hasRun = true;
        }
    }

    function playOpeningSequence(features) {
        if (_hasRun || !features || !features.length || !_map) {
            // If already played or missing data, just fit instantly
            if (features && features.length && _map) {
                MapModule.fitToFeatures(features);
            }
            return;
        }
        
        sessionStorage.setItem('gis_animation_played', 'true');
        _hasRun = true;
        _isAnimating = true;

        // Calculate final target bounds
        _targetBounds = _calculateBounds(features);

        // Build Skip Button
        _createSkipButton();

        // Disable map interaction during animation
        _map.dragging.disable();
        _map.touchZoom.disable();
        _map.doubleClickZoom.disable();
        _map.scrollWheelZoom.disable();
        _map.boxZoom.disable();
        _map.keyboard.disable();

        // ── STAGE 1: GLOBAL VIEW (Earth / Ocean) ──
        _map.setView([25, -40], 3, { animate: false }); 

        // ── STAGE 2: REGIONAL VIEW ──
        _timeoutIds.push(setTimeout(() => {
            if (!_isAnimating) return;
            _map.flyTo([43.80, -120.55], 6, { duration: 1.5, easeLinearity: 0.25 });
        }, 1500));

        // ── STAGE 3: STUDY REGION ──
        _timeoutIds.push(setTimeout(() => {
            if (!_isAnimating) return;
            _map.flyTo([45.52, -122.60], 9, { duration: 1.2, easeLinearity: 0.25 });
        }, 3200));

        // ── STAGE 4 & 5: LOCAL MAP / FINAL TARGET ──
        _timeoutIds.push(setTimeout(() => {
            if (!_isAnimating) return;
            // Target Gresham / East Portland scale
            _map.flyTo([45.515, -122.48], 12.5, { 
                duration: 2.0, 
                easeLinearity: 0.25 
            });
        }, 4600));

        // Cleanup after final animation
        _timeoutIds.push(setTimeout(() => {
            if (_isAnimating) {
                _endAnimation();
            }
        }, 6800));
    }

    function _calculateBounds(features) {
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

    function _createSkipButton() {
        _skipBtn = document.createElement('button');
        _skipBtn.className = 'animation-skip-btn';
        _skipBtn.innerHTML = 'Skip Intro <span>⏭</span>';
        _skipBtn.onclick = _endAnimation;
        document.body.appendChild(_skipBtn);
    }

    function _endAnimation() {
        _isAnimating = false;

        // Clear all scheduled animations
        _timeoutIds.forEach(clearTimeout);
        _timeoutIds = [];

        // Remove skip button
        if (_skipBtn && _skipBtn.parentNode) {
            _skipBtn.parentNode.removeChild(_skipBtn);
            _skipBtn = null;
        }

        // Restore map interaction
        if (_map) {
            _map.dragging.enable();
            _map.touchZoom.enable();
            _map.doubleClickZoom.enable();
            _map.scrollWheelZoom.enable();
            _map.boxZoom.enable();
            _map.keyboard.enable();
        }

        if (_targetBounds && _map) {
            // Stop any ongoing flyTo immediately by using setView/fitBounds without animation
            _map.stop();
            _map.fitBounds(_targetBounds, { padding: [60, 60], maxZoom: 13, animate: false });
        }
    }

    return { init, playOpeningSequence };
})();
