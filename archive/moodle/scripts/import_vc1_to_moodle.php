<?php

declare(strict_types=1);

define('CLI_SCRIPT', true);

require '/var/www/html/public/config.php';
require_once $CFG->dirroot . '/course/lib.php';

global $DB;

$sectionsJsonPath = '/tmp/vc1_sections.json';
if (!file_exists($sectionsJsonPath)) {
    fwrite(STDERR, "No se encontro $sectionsJsonPath\n");
    exit(1);
}

$raw = file_get_contents($sectionsJsonPath);
$sections = json_decode($raw, true);
if (!is_array($sections) || count($sections) === 0) {
    fwrite(STDERR, "JSON de secciones invalido o vacio\n");
    exit(1);
}

$courseFullname = 'Vida Cristiana 1 - Primeros Pasos';
$courseShortname = 'VC1-CDD';

$sectionHeroImages = [
    'Introducción' => '/local/courseassets/vc1/intro.jpg',
    'Tema 1: Caminando en una Nueva Vida' => '/local/courseassets/vc1/tema1.jpg',
    'Tema 2: Creciendo en mi Relación con Dios. Parte' => '/local/courseassets/vc1/tema2.jpg',
    'Tema 3: La Paternidad de Dios' => '/local/courseassets/vc1/tema3.jpg',
    'Tema 4: La Familia de Dios' => '/local/courseassets/vc1/tema4.jpg',
    'Tema 5: El Camino a la Bendición Financiera. Parte' => '/local/courseassets/vc1/tema5.jpg',
    'Tema 6: Venciendo los Obstáculos' => '/local/courseassets/vc1/tema6.jpg',
    'Tema 7: ¿Quién es un Discípulo?' => '/local/courseassets/vc1/tema7.jpg',
    'Tema 8: El Bautismo y la Cena del Señor' => '/local/courseassets/vc1/tema8.jpg',
];

$bannerLogoPath = '/local/courseassets/branding/logo-sdn.svg';

function clean_line(string $line): string {
    $line = trim($line);
    $line = preg_replace('/\s+/u', ' ', $line);
    return $line;
}

function base_style_block(): string {
    return '<style>
        .vc1-wrap { font-size: 20px; line-height: 1.75; max-width: 980px; margin: 0 auto; color: #1b1f24; }
        .vc1-brand-banner { display:flex; align-items:center; gap:16px; background: linear-gradient(135deg, #0f4c5c 0%, #1f8a70 100%); border-radius: 16px; padding: 14px 16px; margin: 10px 0 18px; color:#fff; }
        .vc1-brand-banner img { width: 220px; max-width: 45%; min-width: 120px; height: auto; }
        .vc1-brand-text { font-size: 1.02rem; line-height: 1.5; }
        .vc1-chip { display:inline-block; background:#f6f4d2; color:#5a3e1b; border-radius:999px; padding:6px 12px; font-size:0.95rem; font-weight:700; margin-top:6px; }
        .vc1-title { font-size: 2rem; line-height: 1.3; margin: 0 0 12px 0; color: #0f4c5c; }
        .vc1-subtitle { font-size: 1.35rem; line-height: 1.4; margin: 18px 0 10px; color: #185a6b; }
        .vc1-card { background: #ffffff; border: 1px solid #dde5ea; border-radius: 14px; padding: 16px 18px; margin: 12px 0; box-shadow: 0 1px 4px rgba(0,0,0,.05); }
        .vc1-card p { margin: 0.65em 0; }
        .vc1-callout { border-left: 6px solid #1f8a70; background: #f2faf7; }
        .vc1-reflect { border-left: 6px solid #d17a22; background: #fff8ef; }
        .vc1-prayer { border-left: 6px solid #6c63ff; background: #f5f4ff; }
        .vc1-verse { border-left: 6px solid #4a6fa5; background: #f2f7ff; font-style: italic; }
        .vc1-list { margin: 10px 0 12px 0; padding-left: 1.2em; }
        .vc1-list li { margin: 0.5em 0; }
        .vc1-divider { border: none; border-top: 1px dashed #c7d4dd; margin: 18px 0; }
    </style>';
}

function render_brand_banner(string $logoPath): string {
    $safeLogo = htmlspecialchars($logoPath, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    return '<div class="vc1-brand-banner">'
        . '<img src="' . $safeLogo . '" alt="Sanidad de las Naciones" loading="lazy" />'
        . '<div class="vc1-brand-text">'
        . '<strong>Sanidad de las Naciones</strong><br />'
        . 'Curso formativo con lectura guiada, lenguaje claro y bloques visuales para aprendizaje progresivo.'
        . '<div class="vc1-chip">Lectura Amigable · Adultos Mayores</div>'
        . '</div>'
        . '</div>';
}

function list_candidate(string $line): bool {
    if (mb_strlen($line) > 180) {
        return false;
    }
    if (preg_match('/[:?]$/u', $line)) {
        return false;
    }
    if (!preg_match('/^[A-ZÁÉÍÓÚÑ¿¡]/u', $line)) {
        return false;
    }
    return (bool)preg_match('/\.$/u', $line);
}

function flush_list(array &$listbuffer, string &$html): void {
    if (!$listbuffer) {
        return;
    }
    $html .= '<div class="vc1-card"><ul class="vc1-list">';
    foreach ($listbuffer as $item) {
        $html .= '<li>' . htmlspecialchars($item, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8') . '</li>';
    }
    $html .= '</ul></div>';
    $listbuffer = [];
}

function section_lines_to_html(array $lines, string $sectiontitle = '', ?string $heroImageUrl = null, ?string $bannerLogo = null): string {
    $html = base_style_block() . '<div class="vc1-wrap">';
    if ($bannerLogo) {
        $html .= render_brand_banner($bannerLogo);
    }
    if ($sectiontitle !== '') {
        $html .= '<h2 class="vc1-title">' . htmlspecialchars($sectiontitle, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8') . '</h2>';
    }
    if ($heroImageUrl) {
        $safeUrl = htmlspecialchars($heroImageUrl, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        $safeAlt = htmlspecialchars('Imagen de apoyo: ' . $sectiontitle, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        $html .= '<div class="vc1-card" style="padding:10px; overflow:hidden">'
            . '<img src="' . $safeUrl . '" alt="' . $safeAlt . '" style="width:100%; height:auto; border-radius:12px; display:block" loading="lazy" />'
            . '</div>';
    }

    $seen = [];
    $listbuffer = [];
    $lastWasPrompt = false;

    foreach ($lines as $line) {
        $line = clean_line((string)$line);
        if ($line === '') {
            continue;
        }

        if (isset($seen[$line])) {
            continue;
        }
        $seen[$line] = true;

        $escaped = htmlspecialchars($line, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');

        if (preg_match('/^(VERDAD CENTRAL)/iu', $line)) {
            flush_list($listbuffer, $html);
            $html .= '<div class="vc1-card vc1-callout"><h3 class="vc1-subtitle" style="margin-top:0">' . $escaped . '</h3></div>';
            $lastWasPrompt = true;
            continue;
        }

        if (preg_match('/^(Para reflexionar y participar)/iu', $line)) {
            flush_list($listbuffer, $html);
            $html .= '<div class="vc1-card vc1-reflect"><h3 class="vc1-subtitle" style="margin-top:0">' . $escaped . '</h3></div>';
            $lastWasPrompt = true;
            continue;
        }

        if (preg_match('/^(Oraci[oó]n)/iu', $line)) {
            flush_list($listbuffer, $html);
            $html .= '<div class="vc1-card vc1-prayer"><h3 class="vc1-subtitle" style="margin-top:0">' . $escaped . '</h3></div>';
            $lastWasPrompt = true;
            continue;
        }

        if (preg_match('/^(Objetivos del Curso|Resumen|Notas)/iu', $line)) {
            flush_list($listbuffer, $html);
            $html .= '<h3 class="vc1-subtitle">' . $escaped . '</h3><hr class="vc1-divider" />';
            $lastWasPrompt = true;
            continue;
        }

        if (mb_strlen($line) <= 90 && preg_match('/:$/u', $line)) {
            flush_list($listbuffer, $html);
            $html .= '<h3 class="vc1-subtitle">' . $escaped . '</h3>';
            $lastWasPrompt = true;
            continue;
        }

        if (preg_match('/^¿.+\?$/u', $line)) {
            flush_list($listbuffer, $html);
            $html .= '<div class="vc1-card vc1-reflect"><h3 class="vc1-subtitle" style="margin-top:0">' . $escaped . '</h3></div>';
            $lastWasPrompt = true;
            continue;
        }

        if (preg_match('/^".*"$/u', $line) || preg_match('/\([^\)]*\)$/u', $line)) {
            flush_list($listbuffer, $html);
            $html .= '<div class="vc1-card vc1-verse"><p>' . $escaped . '</p></div>';
            $lastWasPrompt = false;
            continue;
        }

        if ($lastWasPrompt && list_candidate($line)) {
            $listbuffer[] = $line;
            continue;
        }

        flush_list($listbuffer, $html);

        $html .= '<div class="vc1-card"><p>' . $escaped . '</p></div>';
        $lastWasPrompt = false;
    }

    flush_list($listbuffer, $html);

    $html .= '</div>';

    return $html;
}

$introSection = $sections[0];
$topicSections = array_slice($sections, 1, 8);
$numsections = max(8, count($topicSections));

$existing = $DB->get_record('course', ['shortname' => $courseShortname]);
if ($existing) {
    $courseid = (int)$existing->id;
    $DB->set_field('course', 'fullname', $courseFullname, ['id' => $courseid]);
    course_get_format($courseid)->update_course_format_options([
        'numsections' => $numsections,
        'coursedisplay' => 1,
    ]);
    rebuild_course_cache($courseid, true);
    echo "Curso existente actualizado: {$courseid}\n";
} else {
    $data = (object)[
        'fullname' => $courseFullname,
        'shortname' => $courseShortname,
        'category' => 1,
        'summary' => 'Curso importado desde material de Vida Cristiana 1 con formato en secciones para lectura en linea.',
        'summaryformat' => FORMAT_HTML,
        'format' => 'topics',
        'numsections' => $numsections,
        'visible' => 1,
    ];
    $course = create_course($data);
    $courseid = (int)$course->id;
    course_get_format($courseid)->update_course_format_options([
        'numsections' => $numsections,
        'coursedisplay' => 1,
    ]);
    echo "Curso creado: {$courseid}\n";
}

// Asegura que existan secciones 0..N.
course_create_sections_if_missing($courseid, range(0, $numsections));

$introHero = $sectionHeroImages['Introducción'] ?? null;
$introHtml = section_lines_to_html((array)($introSection['lines'] ?? []), 'Introducción', $introHero, $bannerLogoPath);
/** @var stdClass $section0 */
$section0 = $DB->get_record('course_sections', ['course' => $courseid, 'section' => 0], '*', MUST_EXIST);
course_update_section($courseid, $section0, [
    'summary' => $introHtml,
    'summaryformat' => FORMAT_HTML,
]);

$index = 1;
foreach ($topicSections as $topic) {
    $title = clean_line((string)($topic['title'] ?? "Tema {$index}"));
    $heroImage = $sectionHeroImages[$title] ?? null;
    $html = section_lines_to_html((array)($topic['lines'] ?? []), $title, $heroImage, $bannerLogoPath);

    /** @var stdClass $sectionrecord */
    $sectionrecord = $DB->get_record('course_sections', ['course' => $courseid, 'section' => $index], '*', MUST_EXIST);

    course_update_section($courseid, $sectionrecord, [
        'name' => $title,
        'summary' => $html,
        'summaryformat' => FORMAT_HTML,
    ]);

    echo "Seccion {$index} cargada: {$title}\n";
    $index++;
}

echo "Importacion completada. Curso ID: {$courseid}\n";
