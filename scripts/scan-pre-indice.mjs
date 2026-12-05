#!/usr/bin/env node
// scan-pre-indice — verificador de estructura de la documentación.
//
// Regla de la serie (AGENTS.md):
//   # Título
//   ## Índice
//   ...contenido...
// NADA entre el H1 y el índice (ni blockquotes, ni notas introductorias, ni
// frases de proceso). Si un documento no tiene índice, su contenido empieza
// dentro de la primera sección `##`. Aplica a todo lo que hay en `doc/`.
//
// Excepciones REALES de la serie, codificadas aquí (no son fallos):
//   · "Stubs": documentos cuyo contenido canónico vive en el repositorio
//     original (`> **Este documento vive en el proyecto original.**`). Solo se
//     les exige el H1.
//   · `## Indice` sin tilde (docs antiguos) — se aceptan las dos grafías, y
//     también los documentos SIN índice: el contenido empieza en la primera
//     sección `##` (la regla lo permite).
//   · Las anclas pueden ir con o sin acentos (`#387-qué-...` y
//     `#171-autenticacion-...` conviven): se comparan normalizando.
//   · El README lleva una descripción entre el H1 y el índice (estilo de la
//     serie en los 4 repos): a él solo se le pide H1 y enlaces sanos.
//
// Comprueba en TODOS los ficheros:
//   · los enlaces relativos a otros .md apuntan a ficheros que existen;
//   · las anclas (#...) resuelven a un encabezado real del fichero destino.
//
// Uso:  node scripts/scan-pre-indice.mjs [directorio]
// Exit: 0 = todo verde · 1 = hay incidencias.

import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join, resolve, dirname, basename } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OBJETIVOS = [];
const dirArg = process.argv[2];

if (dirArg) {
  const d = resolve(dirArg);
  for (const f of readdirSync(d)) {
    if (f.endsWith(".md")) OBJETIVOS.push(join(d, f));
  }
} else {
  const docDir = join(RAIZ, "doc");
  if (existsSync(docDir)) {
    for (const f of readdirSync(docDir)) {
      if (f.endsWith(".md")) OBJETIVOS.push(join(docDir, f));
    }
  }
  const readme = join(RAIZ, "README.md");
  if (existsSync(readme)) OBJETIVOS.push(readme);
}

/** Quita tildes/acentos (las dos grafías de anclas conviven en la serie). */
const sinTildes = (s) => s.normalize("NFD").replace(/\p{M}/gu, "");

/** Ancla estilo GitHub: minúsculas, sin puntuación, espacios → guion. */
const slug = (texto) =>
  sinTildes(texto)
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s+/g, "-");

/** Conjunto de anclas de un fichero, en ambas grafías. */
const anclasDe = (lineas) => {
  const set = new Set();
  for (const linea of lineas) {
    const m = /^(#{1,6})\s+(.+?)\s*$/.exec(linea);
    if (!m) continue;
    const s = slug(m[2]);
    set.add(s);
    set.add(sinTildes(s));
  }
  return set;
};

let problemas = 0;
const anotar = (f, linea, msg) => {
  problemas++;
  console.log("  x " + basename(f) + (linea ? ":" + linea : "") + " -> " + msg);
};

const anclasPorFichero = new Map();
const textoPorFichero = new Map();
for (const f of OBJETIVOS) {
  const lineas = readFileSync(f, "utf8").split(/\r?\n/);
  textoPorFichero.set(f, lineas);
  anclasPorFichero.set(f, anclasDe(lineas));
}

for (const f of OBJETIVOS) {
  const lineas = textoPorFichero.get(f);
  const rel = basename(f);
  const esGuia = f.includes("/doc/") || f.includes("\\doc\\");
  const esStub = lineas.some((l) => l.includes("Este documento vive en el"));

  // 1) H1 como primera línea no vacía.
  let i = 0;
  while (i < lineas.length && lineas[i].trim() === "") i++;
  if (i >= lineas.length || !/^#\s/.test(lineas[i])) {
    anotar(f, i + 1, "la primera linea no vacia debe ser un H1 (`# Titulo`)");
    continue;
  }

  // 2) camino hasta la primera sección.
  if (esStub) {
    // "Este documento vive en el proyecto/repo original": solo redirige,
    // su contenido canónico está en otro repositorio → solo se exige el H1.
  } else if (esGuia) {
    // Regla de AGENTS.md: NADA entre el H1 y el índice; y si el documento no
    // tiene índice, su contenido empieza dentro de la primera sección `##`.
    let haySeccion = false;
    for (let j = i + 1; j < lineas.length; j++) {
      const l = lineas[j].trim();
      if (l === "") continue;
      if (/^##\s/.test(l)) {
        haySeccion = true;
        break;
      }
      anotar(f, j + 1, "contenido entre el H1 y la primera seccion `##`: "
        + JSON.stringify(l.slice(0, 60)));
      break;
    }
    if (!haySeccion) anotar(f, 0, "no hay ninguna seccion `##` tras el H1");
  }
  // El README (fuera de doc/) solo exige el H1: es el estilo de la serie.

  // 3) enlaces a otros .md y anclas internas.
  const misAnclas = anclasPorFichero.get(f);
  const dir = dirname(f);
  lineas.forEach((linea, idx) => {
    const re = /\[[^\]]*\]\(([^)]+)\)/g;
    let m;
    while ((m = re.exec(linea)) !== null) {
      const destino = m[1].split("#")[0];
      const ancla = m[1].includes("#") ? m[1].split("#")[1] : null;
      const esUrl = /^(https?:|mailto:)/i.test(destino) || destino === "";

      if (!esUrl && destino && /\.(md|markdown)$/i.test(destino)) {
        const absoluto = join(dir, destino);
        if (!existsSync(absoluto)) {
          anotar(f, idx + 1, "enlace roto -> " + destino);
        } else if (ancla) {
          const objetivos = anclasPorFichero.get(absoluto);
          if (objetivos && !objetivos.has(ancla) && !objetivos.has(sinTildes(ancla))) {
            anotar(f, idx + 1, "ancla inexistente -> " + destino + "#" + ancla);
          }
        }
      } else if (!esUrl && ancla && !misAnclas.has(ancla) && !misAnclas.has(sinTildes(ancla))) {
        anotar(f, idx + 1, "ancla interna inexistente -> #" + ancla);
      }
    }
  });
}

if (problemas === 0) {
  console.log("scan-pre-indice: OK - " + OBJETIVOS.length + " ficheros sin incidencias.");
  process.exit(0);
}
console.log("scan-pre-indice: " + problemas + " incidencia(s).");
process.exit(1);
