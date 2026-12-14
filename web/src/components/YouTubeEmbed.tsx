'use client';
import { useEffect, useState } from 'react';
import { getYouTubeEmbedUrl } from '@/lib/youtube';
import { PlayCircle, Video } from 'lucide-react';
import { Spinner } from '@/components/ui/Loaders';

interface Props {
  url?: string | null;
  title?: string;
  className?: string;
}

export default function YouTubeEmbed({ url, title = 'Intro video', className = '' }: Props) {
  const embedUrl = getYouTubeEmbedUrl(url);
  // The YouTube player takes a moment to boot; show a placeholder until the iframe has loaded.
  const [loaded, setLoaded] = useState(false);
  useEffect(() => { setLoaded(false); }, [embedUrl]);

  if (!embedUrl) {
    return (
      <div className={`aspect-video w-full rounded-xl bg-gray-100 border border-gray-200 flex flex-col items-center justify-center gap-1.5 text-gray-400 ${className}`}>
        <Video size={20} />
        <span className="text-xs">No intro video</span>
      </div>
    );
  }

  return (
    <div className={`relative aspect-video w-full rounded-xl overflow-hidden bg-black ${className}`}>
      {!loaded && (
        <div role="status" aria-label="Loading video" className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-gray-900 text-white/70">
          <PlayCircle size={28} className="opacity-60" />
          <Spinner size={18} onDark />
        </div>
      )}
      <iframe
        className="w-full h-full"
        src={embedUrl}
        title={title}
        frameBorder="0"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
        allowFullScreen
        onLoad={() => setLoaded(true)}
      />
    </div>
  );
}
