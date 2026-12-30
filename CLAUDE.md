# Reglas del repo

- JavaScript (no TypeScript), ESM. Textos de error y UI en español rioplatense.
- Pesos siempre en gramos en la base y en la lógica; kg solo en la entrada/salida (API de cargas, Excel).
- Nunca editar una migración ya aplicada: agregar `migrations/NNN_nombre.sql`.
- Antes de pushear: `npm test` contra un Postgres de prueba (los tests borran el esquema).
- Fechas al usuario: dd/mm/aaaa y hora de 24 h, zona America/Argentina/Buenos_Aires.
- Railway: el proyecto es `adaggio-stock` (id 88ada093-9921-40df-a0a1-ba9f1a739bd7; servicios `adaggio-servidor`, `adaggio-base-de-datos` y bucket `adaggio-copias-de-seguridad`). No tocar ningún otro proyecto de Railway.
