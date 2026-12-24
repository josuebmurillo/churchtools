# Migraciones de la base de datos

El esquema se versiona con Alembic. Las migraciones viven en `backend/app/migrations/versions/` y se aplican solas al arrancar el backend (`app/core/migrations.py`).

## Qué pasa al arrancar

| Estado de la base | Qué hace |
|---|---|
| Vacía (instalación nueva) | Los módulos crean las tablas y la base se marca en la última versión. |
| Creada antes de Alembic (sin tabla `alembic_version`) | Se marca en `0001_base` y se aplican las migraciones siguientes. |
| Con `alembic_version` | Se aplican las migraciones pendientes. |

Volver a arrancar no repite nada. Antes de actualizar en producción, haz un respaldo ([respaldos](respaldos.md)).

## Migraciones actuales

- `0001_base`: el esquema al adoptar Alembic (2026-12-18). Una base anterior no la ejecuta: solo se marca.
- `0002_alinear`: corrige lo que las funciones `ensure_*` dejaban distinto en bases anteriores (`events.audience` sin `NOT NULL`, falta el índice `ix_songs_status`). En una base nueva no cambia nada.
- `0003` a `0008`: cambios de cada función nueva; la primera línea de cada archivo dice qué hace.
- `0009`: índices para las consultas más usadas. Antes borra permisos y roles asignados a cuentas que ya no existen.
- `0010`: notas de ensayo compartidas (`repertoires.notes`).

## Cambiar el esquema

1. Cambia el modelo (la clase `...Model` del módulo).
2. Genera la migración desde `backend/`, contra una base vacía:

   ```sh
   CHURCH_DATABASE_URL=sqlite:////tmp/vacia.db alembic upgrade head
   CHURCH_DATABASE_URL=sqlite:////tmp/vacia.db alembic revision --autogenerate --rev-id 0003_descripcion -m "descripción"
   ```

3. Revisa el archivo generado: Alembic no detecta renombres (los ve como borrar y crear) ni cambios de tipo. En SQLite, los cambios de columna van dentro de `op.batch_alter_table`.
4. Corre las pruebas. `tests/test_migrations.py` falla si un modelo cambia sin su migración.

No agregues funciones `ensure_*` nuevas en los módulos: las que existen quedan solo para bases anteriores a Alembic.
