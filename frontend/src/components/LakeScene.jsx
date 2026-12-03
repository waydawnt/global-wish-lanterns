import { useEffect, useRef } from 'react';
import { createWorld } from '../scene/world.js';
import { getWishes, subscribe } from '../wishStore.js';

// Thin React wrapper around the Three.js world. Remount (change `tier`) to
// rebuild the scene at a different quality.
const LakeScene = ({ tier, cameraMode = 'shore', festival = null, onLanternClick, onLoaded, onStats, onFollowChange, apiRef }) => {
    const worldRef = useRef(null);
    const cameraModeRef = useRef(cameraMode);
    const mountRef = useRef(null);
    const callbacks = useRef({ onLanternClick, onLoaded, onStats, onFollowChange });

    useEffect(() => {
        callbacks.current = { onLanternClick, onLoaded, onStats, onFollowChange };
    }, [onLanternClick, onLoaded, onStats, onFollowChange]);

    useEffect(() => {
        const container = mountRef.current;
        let world;
        try {
            world = createWorld(container, {
                tier,
                onLanternClick: (wish) => callbacks.current.onLanternClick?.(wish),
                onStats: (s) => callbacks.current.onStats?.(s),
                onFollowChange: (v) => callbacks.current.onFollowChange?.(v),
                cameraMode: cameraModeRef.current,
                festival,
            });
            worldRef.current = world;
            if (apiRef) apiRef.current = world;
        } catch (err) {
            console.error('Could not start the 3D scene:', err);
            callbacks.current.onLoaded?.();
            return undefined;
        }

        world.resetWishes(getWishes());
        const unsubscribe = subscribe((event) => {
            if (event.type === 'reset') world.resetWishes(event.wishes);
            else if (event.type === 'add') world.addWish(event.wish, { live: true, own: event.own });
        });

        // Reveal once the first frames are on screen.
        const reveal = requestAnimationFrame(() => requestAnimationFrame(() => callbacks.current.onLoaded?.()));

        return () => {
            cancelAnimationFrame(reveal);
            unsubscribe();
            world.dispose();
            worldRef.current = null;
            if (apiRef) apiRef.current = null;
        };
    }, [tier, apiRef, festival]);

    // Switch camera mode without rebuilding the scene.
    useEffect(() => {
        cameraModeRef.current = cameraMode;
        worldRef.current?.setCameraMode(cameraMode);
    }, [cameraMode]);

    return <div ref={mountRef} style={{ position: 'absolute', inset: 0, width: '100vw', height: '100vh' }} />;
};

export default LakeScene;
