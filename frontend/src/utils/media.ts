// Enlaces de una canción: qué servicio es, cómo se incrusta y de dónde sale su miniatura.
export const normalizeApiMediaUrl = (url: string | null | undefined) => {
  if (!url) return ''
  if (url.startsWith('http://') || url.startsWith('https://')) return url
  if (url.startsWith('/api/')) return url
  if (url.startsWith('/')) return `/api${url}`
  return url
}

export type MediaProvider = 'youtube' | 'soundcloud' | 'spotify' | 'apple' | 'unknown'

export const getMediaProvider = (rawUrl: string | null | undefined): MediaProvider => {
  if (!rawUrl) return 'unknown'
  const value = rawUrl.trim()
  if (!value) return 'unknown'
  if (/^[a-zA-Z0-9_-]{11}$/.test(value)) return 'youtube'

  try {
    const parsed = new URL(value)
    const host = parsed.hostname.replace('www.', '')
    if (host === 'youtu.be' || host.endsWith('youtube.com')) return 'youtube'
    if (host.endsWith('soundcloud.com') || host === 'snd.sc' || host === 'w.soundcloud.com') return 'soundcloud'
    if (host.endsWith('spotify.com')) return 'spotify'
    if (host.endsWith('music.apple.com') || host.endsWith('itunes.apple.com') || host.endsWith('embed.music.apple.com')) {
      return 'apple'
    }
  } catch {
    return 'unknown'
  }

  return 'unknown'
}

const extractYouTubeVideoId = (rawUrl: string | null | undefined) => {
  if (!rawUrl) return ''
  const value = rawUrl.trim()
  if (!value) return ''
  if (/^[a-zA-Z0-9_-]{11}$/.test(value)) return value

  try {
    const parsed = new URL(value)
    const host = parsed.hostname.replace('www.', '')

    if (host === 'youtu.be') {
      return parsed.pathname.split('/').filter(Boolean)[0] ?? ''
    }

    if (host.endsWith('youtube.com')) {
      if (parsed.pathname === '/watch') return parsed.searchParams.get('v') ?? ''
      if (parsed.pathname.startsWith('/embed/')) return parsed.pathname.split('/')[2] ?? ''
      if (parsed.pathname.startsWith('/shorts/')) return parsed.pathname.split('/')[2] ?? ''
      if (parsed.pathname.startsWith('/live/')) return parsed.pathname.split('/')[2] ?? ''
      if (parsed.pathname.startsWith('/v/')) return parsed.pathname.split('/')[2] ?? ''
    }
  } catch {
    return ''
  }

  return ''
}

export const getMediaEmbedUrl = (rawUrl: string | null | undefined) => {
  if (!rawUrl) return ''
  const value = rawUrl.trim()
  if (!value) return ''

  const provider = getMediaProvider(value)
  if (provider === 'youtube') {
    const videoId = extractYouTubeVideoId(value)
    return videoId ? `https://www.youtube-nocookie.com/embed/${videoId}?rel=0` : ''
  }

  try {
    const parsed = new URL(value)
    const host = parsed.hostname.replace('www.', '')

    if (provider === 'soundcloud') {
      return `https://w.soundcloud.com/player/?url=${encodeURIComponent(value)}&color=%237c5cff&auto_play=false&hide_related=false&show_comments=false&show_user=true&show_reposts=false&visual=true`
    }

    if (provider === 'spotify') {
      const parts = parsed.pathname.split('/').filter(Boolean)
      if (parts.length >= 2) {
        const mediaType = parts[0]
        const mediaId = parts[1]
        if (['track', 'album', 'playlist', 'episode', 'show', 'artist'].includes(mediaType)) {
          return `https://open.spotify.com/embed/${mediaType}/${mediaId}?utm_source=generator`
        }
      }
    }

    if (provider === 'apple') {
      if (host.startsWith('embed.music.apple.com')) return value
      const cleanPath = parsed.pathname.startsWith('/embed/') ? parsed.pathname : `/embed${parsed.pathname}`
      return `https://embed.music.apple.com${cleanPath}${parsed.search}`
    }
  } catch {
    return ''
  }

  return ''
}

export const normalizeMediaUrl = (rawUrl: string | null | undefined) => {
  if (!rawUrl) return null
  const value = rawUrl.trim()
  if (!value) return null

  const provider = getMediaProvider(value)
  if (provider === 'youtube') {
    const videoId = extractYouTubeVideoId(value)
    return videoId ? `https://www.youtube.com/watch?v=${videoId}` : null
  }

  return provider === 'unknown' ? null : value
}

export const getMediaPlaceholderLabel = (provider: MediaProvider, songName: string) => {
  if (provider === 'youtube') return 'YT'
  if (provider === 'soundcloud') return 'SC'
  if (provider === 'spotify') return 'SP'
  if (provider === 'apple') return 'AM'
  return songName.slice(0, 1).toUpperCase()
}

const getYouTubeThumbnailUrl = (rawUrl: string | null | undefined) => {
  const videoId = extractYouTubeVideoId(rawUrl)
  return videoId ? `https://img.youtube.com/vi/${videoId}/hqdefault.jpg` : ''
}

const normalizeAppleArtworkUrl = (rawArtworkUrl: string | null | undefined) => {
  if (!rawArtworkUrl) return ''
  const value = rawArtworkUrl.trim()
  if (!value) return ''
  return value
    .replace(/\/\d+x\d+bb(?=\.(jpg|jpeg|png))/i, '/1200x1200bb')
    .replace(/\{w\}x\{h\}bb(?=\.(jpg|jpeg|png))/i, '1200x1200bb')
}

const parseAppleMediaIds = (rawUrl: string) => {
  try {
    const parsed = new URL(rawUrl)
    const trackId = parsed.searchParams.get('i') ?? ''
    const pathParts = parsed.pathname.split('/').filter(Boolean)
    const albumId = pathParts[pathParts.length - 1] ?? ''

    const sanitizeId = (candidate: string) => (candidate && /^\d+$/.test(candidate) ? candidate : '')

    return {
      trackId: sanitizeId(trackId),
      albumId: sanitizeId(albumId),
    }
  } catch {
    return {
      trackId: '',
      albumId: '',
    }
  }
}

const fetchAppleThumbnailFromLookup = async (rawUrl: string) => {
  const { trackId, albumId } = parseAppleMediaIds(rawUrl)
  const idsToTry = [trackId, albumId].filter((id, index, all) => Boolean(id) && all.indexOf(id) === index)

  for (const id of idsToTry) {
    const response = await fetch(`https://itunes.apple.com/lookup?id=${id}`)
    if (!response.ok) continue

    const payload = (await response.json()) as {
      results?: Array<{ artworkUrl100?: string; artworkUrl60?: string }>
    }
    const artwork = payload.results?.find((item) => item.artworkUrl100 || item.artworkUrl60)
    const normalized = normalizeAppleArtworkUrl(artwork?.artworkUrl100 ?? artwork?.artworkUrl60 ?? '')
    if (normalized) return normalized
  }

  return ''
}

export const resolveMediaThumbnail = async (rawUrl: string | null | undefined) => {
  if (!rawUrl) return ''
  const value = rawUrl.trim()
  if (!value) return ''

  const provider = getMediaProvider(value)
  if (provider === 'youtube') {
    return getYouTubeThumbnailUrl(value)
  }

  const fetchOEmbedThumbnail = async (endpoint: string) => {
    const response = await fetch(endpoint)
    if (!response.ok) return ''
    const payload = (await response.json()) as { thumbnail_url?: string }
    return payload.thumbnail_url ?? ''
  }

  try {
    if (provider === 'soundcloud') {
      return await fetchOEmbedThumbnail(
        `https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(value)}`
      )
    }

    if (provider === 'spotify') {
      return await fetchOEmbedThumbnail(
        `https://open.spotify.com/oembed?url=${encodeURIComponent(value)}`
      )
    }

    if (provider === 'apple') {
      const oEmbedThumbnail = await fetchOEmbedThumbnail(
        `https://embed.music.apple.com/oembed?url=${encodeURIComponent(value)}`
      )
      if (oEmbedThumbnail) return oEmbedThumbnail

      return await fetchAppleThumbnailFromLookup(value)
    }
  } catch {
    return ''
  }

  return ''
}
