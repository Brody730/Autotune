#!/bin/bash
# Instalador del Motor de pistas para macOS (Apple Silicon e Intel).
# Uso (en la app Terminal):
#   curl -fsSL https://autotune-nu.vercel.app/motor/instalar-mac.sh | bash
# Descarga el motor desde la propia página y lo deja en tu carpeta de usuario.
set -e

BASE="${LSA_MOTOR_BASE:-https://autotune-nu.vercel.app/motor}"
DIR="$HOME/Library/Application Support/LiveStageAssistant/motor"

echo
echo "  MOTOR DE PISTAS - Live Stage Assistant (Mac)"
echo "  ---------------------------------------------"
echo "  Se instalará en: $DIR"
echo "  Descarga unos 2 GB y ocupa unos 5 GB. Puede tardar 10-20 minutos."
echo "  No cierres esta ventana hasta que diga LISTO."
echo

fail() {
  echo
  echo "  No se pudo completar la instalación. Revisa tu conexión a internet"
  echo "  y el espacio libre en disco, y vuelve a pegar el comando."
  exit 1
}
trap fail ERR

mkdir -p "$DIR"
cd "$DIR"
export UV_PYTHON_INSTALL_DIR="$DIR/python"
export UV_CACHE_DIR="$DIR/.uv-cache"

echo "  [1/5] Descargando el motor..."
for f in server.py analyze.py requirements.txt; do
  curl -fsSL "$BASE/$f" -o "$f"
done

ARCH="$(uname -m)"
if [ ! -x bin/uv ]; then
  echo "  [2/5] Descargando el instalador de Python..."
  mkdir -p bin
  if [ "$ARCH" = "arm64" ]; then T=aarch64-apple-darwin; else T=x86_64-apple-darwin; fi
  curl -fsSL "https://github.com/astral-sh/uv/releases/latest/download/uv-$T.tar.gz" | tar -xz -C bin --strip-components 1
fi

if [ ! -x .venv/bin/python ]; then
  echo "  [3/5] Preparando Python..."
  bin/uv venv --python 3.11 .venv
fi

echo "  [4/5] Instalando el separador de instrumentos (lo más tardado)..."
if [ "$ARCH" = "arm64" ]; then
  echo "        Chip Apple (M1/M2/M3/M4) detectado: usará su GPU para ir más rápido."
  bin/uv pip install --python .venv torch==2.5.1 torchaudio==2.5.1
else
  echo "        Mac con Intel: funcionará con el procesador (cada canción tarda varios minutos)."
  # PyTorch dejó de publicar versiones nuevas para Mac Intel en la 2.2
  bin/uv pip install --python .venv torch==2.2.2 torchaudio==2.2.2
fi
bin/uv pip install --python .venv -r requirements.txt
rm -rf .uv-cache

echo "  [5/5] Creando el acceso directo en el escritorio..."
LAUNCHER="$HOME/Desktop/Motor de pistas.command"
cat > "$LAUNCHER" <<LAUNCH
#!/bin/bash
cd "$DIR"
export PYTORCH_ENABLE_MPS_FALLBACK=1
.venv/bin/python server.py
LAUNCH
chmod +x "$LAUNCHER"

cat > "$DIR/actualizar-youtube.command" <<UPD
#!/bin/bash
cd "$DIR"
UV_CACHE_DIR="$DIR/.uv-cache" bin/uv pip install --python .venv -U "yt-dlp[default]"
rm -rf "$DIR/.uv-cache"
UPD
chmod +x "$DIR/actualizar-youtube.command"

trap - ERR
echo
echo "  LISTO. El motor se abre ahora en otra ventana de Terminal: déjala abierta"
echo "  mientras usas \"Pistas\" en la página."
echo "  La próxima vez abre \"Motor de pistas\" desde tu escritorio."
echo
open "$LAUNCHER"
