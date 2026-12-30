# Sloth Logo Studio

[Aplicación web](https://kroggodev.github.io/sloth-logo-studio/) · Estudio de logos para SlothTV / Sloth Radio.

Cuadrícula de revisión semiautomática sin servidor propio. Cada radio tiene un original, fuentes alternativas, ajustes de monocromatización, resultado, aprobación y exportación PNG/SVG de **791 × 716 px**, blanco sobre transparencia. Los datos de trabajo se conservan en IndexedDB y se pueden respaldar/exportar localmente; no se sincronizan ni se publican con GitHub Pages.

## Uso

1. Importar un lote de trabajo privado (JSON) o soltar los archivos sobre los originales. El catálogo público incluye 80 radios y enlaces de referencia; no incluye imágenes.
2. Usar «Buscar originales» para intentar descargar las imágenes de los enlaces públicos. Los servidores pueden bloquear la descarga mediante CORS; abrir la ficha o arrastrar una copia local es el método alternativo.
3. Procesar una radio o el lote pendiente. Comparar, ajustar método/umbral/margen/inversión o sustituir fuentes.
4. Aprobar los resultados correctos y exportar el ZIP. Cada logo tiene PNG, SVG y una referencia en manifest.json.

## Arquitectura

- Motor de monocromatización AssemblyScript compilado a WebAssembly, sin Python en producción.
- Worker dedicado; motor de vectorización Inkvec 0.3.6 de Kroggo Vectorizer, binarios verificados mediante SHA-256.
- HTML/CSS/ES módulos; Pages sirve la carpeta docs. IndexedDB para borradores locales.
- La carga de motores y la búsqueda de fuentes requieren conexión de red; el procesamiento de imágenes queda en el navegador.
- Las fuentes pueden variar en calidad y el algoritmo no garantiza reconstrucción perfecta del logo.

## Desarrollo

```sh
npm ci
npm run build:wasm
npm run fetch:inkvec
npm test
npm run serve
```

Abrir http://localhost:8080. La interfaz incorpora una prueba sintética que no necesita originales externos. Para los tests se pueden usar motores ya verificados mediante INKVEC_TEST_DIR.

## Benchmark de portabilidad

80 fuentes seleccionadas del benchmark anterior, procesadas con los motores WASM: 80/80 PNG válidos y 80/80 SVG vectoriales válidos. Ocho pruebas unitarias aprobadas. Comparación de máscaras contra el motor Python v4: IoU medio 0,660; mediana 0,742. Estos valores miden coincidencia con la máscara anterior, no calidad visual ni precisión de identidad. El port no es numéricamente idéntico: cuantización, propagación y reescalado difieren.

Los originales descargados, resultados de estaciones y datos de aprobación no forman parte de este repositorio público. El benchmark necesita un manifiesto y referencias locales, no distribuidos aquí.
