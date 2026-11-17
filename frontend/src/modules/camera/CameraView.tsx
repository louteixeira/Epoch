import React, { useCallback, useEffect, useRef, useState } from 'react';
import { VideoOff } from 'lucide-react';
import { api } from '../../api/endpoints';
import type { PrinterCamera } from '../../api/endpoints';
import { usePageVisible } from '@/lib/live';
import { cn } from '@/lib/utils';

// How long the printer gets to start sending video before the view says it can't
const START_TIMEOUT_MS = 15000;
// After a camera fails, it's tried again this long later
const RETRY_MS = 10000;

// Why a camera isn't showing: unreachable, or reached but sending video this browser can't play
type Failure = 'unreachable' | 'codec';

// Creality's camera sends only H.264, which Firefox-based browsers often can't play
const canPlayH264 = () => !!RTCRtpReceiver.getCapabilities?.('video')?.codecs.some(c => c.mimeType.toLowerCase() === 'video/h264');

// The camera's offer goes in one piece, so its network addresses are gathered first
const gathered = (peer: RTCPeerConnection) => new Promise<void>(resolve => {
    if (peer.iceGatheringState === 'complete') return resolve();
    const done = () => {
        if (peer.iceGatheringState === 'complete') resolve();
    };
    peer.addEventListener('icegatheringstatechange', done);
    window.setTimeout(resolve, 3000);
});

// Creality's camera service: the page offers to receive video, Epoch's server passes the
// offer to the printer (it sends no CORS headers), and the video comes straight from it
const CrealityVideo: React.FC<{ printerId: number; url: string; onFail: (why: Failure) => void }> = ({ printerId, url, onFail }) => {
    const video = useRef<HTMLVideoElement>(null);
    const [playing, setPlaying] = useState(false);

    useEffect(() => {
        if (!canPlayH264()) return onFail('codec');
        const element = video.current!;
        const peer = new RTCPeerConnection();
        let closed = false;
        // Only a first frame counts: the track arrives with the answer, before any video does.
        // Connected but frameless means the video came and couldn't be decoded.
        const timer = window.setTimeout(
            () => onFail(peer.connectionState === 'connected' ? 'codec' : 'unreachable'),
            START_TIMEOUT_MS,
        );
        const started = () => {
            window.clearTimeout(timer);
            setPlaying(true);
        };
        element.addEventListener('loadeddata', started);
        peer.addTransceiver('video', { direction: 'recvonly' });
        peer.ontrack = event => {
            element.srcObject = event.streams[0] ?? new MediaStream([event.track]);
        };
        peer.onconnectionstatechange = () => {
            if (!closed && peer.connectionState === 'failed') onFail('unreachable');
        };
        (async () => {
            await peer.setLocalDescription(await peer.createOffer());
            await gathered(peer);
            if (closed) return;
            const answer = await api.sendCameraOffer(printerId, url, peer.localDescription!.sdp);
            // The camera answered; an answer the browser refuses names a codec it lacks
            if (!closed) await peer.setRemoteDescription({ type: 'answer', sdp: answer }).catch(() => {
                throw 'codec';
            });
        })().catch(why => {
            if (!closed) onFail(why === 'codec' ? 'codec' : 'unreachable');
        });
        return () => {
            closed = true;
            window.clearTimeout(timer);
            element.removeEventListener('loadeddata', started);
            peer.close();
        };
    }, [printerId, url, onFail]);

    return (
        <>
            <video ref={video} autoPlay muted playsInline className="w-full h-full object-contain" />
            {!playing && (
                <div className="absolute inset-0 flex items-center justify-center text-white/60 text-xs">
                    Connecting to the camera…
                </div>
            )}
        </>
    );
};

// An MJPEG stream never finishes loading, and a removed <img> keeps it open until it's
// collected, so the stream is cut by clearing its src first
const MjpegImage: React.FC<{ url: string; onFail: (why: Failure) => void }> = ({ url, onFail }) => {
    const img = useRef<HTMLImageElement>(null);
    useEffect(() => {
        const element = img.current!;
        const failed = () => onFail('unreachable');
        element.addEventListener('error', failed);
        element.src = url;
        return () => {
            // Clearing src fires an error of its own, which isn't the camera failing
            element.removeEventListener('error', failed);
            element.removeAttribute('src');
        };
    }, [url, onFail]);
    return <img ref={img} alt="Printer camera" className="w-full h-full object-contain" />;
};

interface Props {
    printerId: number;
    className?: string;
}

// A printer's live camera, playing only while the page is visible: hiding the widget or
// window ends the stream, and nothing is recorded. Shows a quiet placeholder without one.
const CameraView: React.FC<Props> = ({ printerId, className }) => {
    const visible = usePageVisible();
    const [camera, setCamera] = useState<PrinterCamera | null>(null);
    const [failed, setFailed] = useState<Failure | null>(null);
    const onFail = useCallback((why: Failure) => setFailed(why), []);

    useEffect(() => {
        let cancelled = false;
        api.getPrinterCamera(printerId)
            .then(found => !cancelled && setCamera(found))
            .catch(() => !cancelled && setCamera({ kind: null, url: null }));
        return () => {
            cancelled = true;
        };
    }, [printerId]);

    // Hidden, the stream is closed; coming back on screen opens it again, failed or not
    useEffect(() => {
        const retry = () => document.visibilityState === 'visible' && setFailed(null);
        document.addEventListener('visibilitychange', retry);
        return () => document.removeEventListener('visibilitychange', retry);
    }, []);

    // A camera that dropped out, or wasn't up yet, gets another try; a codec won't appear
    useEffect(() => {
        if (failed !== 'unreachable') return;
        const timer = window.setTimeout(() => setFailed(null), RETRY_MS);
        return () => window.clearTimeout(timer);
    }, [failed]);

    const playing = visible && camera?.url && !failed;
    return (
        <div className={cn('relative bg-black overflow-hidden flex items-center justify-center', className)}>
            {playing && camera.kind === 'mjpeg' && (
                <MjpegImage url={camera.url!} onFail={onFail} />
            )}
            {playing && camera.kind === 'creality' && (
                <CrealityVideo printerId={printerId} url={camera.url!} onFail={onFail} />
            )}
            {camera && !playing && visible && (
                <div className="flex flex-col items-center gap-1.5 px-4 text-center text-white/60 text-xs">
                    <VideoOff size={20} strokeWidth={1.75} />
                    {!camera.url ? 'No camera found'
                        : failed === 'codec' ? "This browser can't play the printer's video (H.264). Open it in Edge, Chrome or the Epoch app."
                        : "Couldn't reach the camera"}
                </div>
            )}
        </div>
    );
};

export default CameraView;
