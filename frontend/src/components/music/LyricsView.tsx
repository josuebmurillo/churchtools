/** Letra en Markdown sencillo: títulos (#, ##) y párrafos con sus saltos de línea. */
const LyricsView = ({ markdown: rawMarkdown }: { markdown: string }) => {
  const markdown = rawMarkdown.trim()
  if (!markdown) {
    return <p className="music-lyrics-empty">No hay letra disponible para esta canción.</p>
  }

  const blocks = markdown
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean)

  return blocks.map((block, index) => {
    const heading1 = block.match(/^#\s+(.+)$/)
    if (heading1) {
      return <h1 key={`lyrics-h1-${index}`}>{heading1[1].trim()}</h1>
    }

    const heading2 = block.match(/^##\s+(.+)$/)
    if (heading2) {
      return <h2 key={`lyrics-h2-${index}`}>{heading2[1].trim()}</h2>
    }

    const lines = block.split('\n')
    return (
      <p key={`lyrics-p-${index}`}>
        {lines.map((line, lineIndex) => (
          <span key={`lyrics-line-${index}-${lineIndex}`}>
            {line}
            {lineIndex < lines.length - 1 ? <br /> : null}
          </span>
        ))}
      </p>
    )
  })
}

export default LyricsView
