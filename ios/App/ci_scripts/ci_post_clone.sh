#!/bin/sh
# Xcode Cloud: собирает веб-часть Bookser до того, как Xcode соберёт оболочку.
# Запускается автоматически после клонирования (ios/App/ci_scripts/ci_post_clone.sh).
# Шаги те же, что у `npm run ios:sync` на Mac: npm ci → tsc → vite build → cap sync ios.
# Документация: docs/APP_STORE.md, раздел «Сборка без Mac: Xcode Cloud».
set -eu

NODE_MAJOR=20
NODE_VERSION="${BOOKSER_NODE_VERSION:-20.19.5}"
REPO="${CI_PRIMARY_REPOSITORY_PATH:-$(cd "$(dirname "$0")/../../.." && pwd)}"

log() { printf '\n[ci_post_clone] %s\n' "$*"; }

have_node() {
  command -v node >/dev/null 2>&1 || return 1
  major=$(node -p 'process.versions.node.split(".")[0]')
  [ "$major" -ge "$NODE_MAJOR" ]
}

install_node() {
  # Сначала Homebrew (есть на образах Xcode Cloud), иначе официальный архив с nodejs.org.
  if command -v brew >/dev/null 2>&1 && brew install "node@${NODE_MAJOR}" >/dev/null 2>&1; then
    export PATH="$(brew --prefix "node@${NODE_MAJOR}")/bin:$PATH"
    have_node && return 0
  fi
  case "$(uname -m)" in
    arm64) arch=arm64 ;;
    *) arch=x64 ;;
  esac
  tarball="node-v${NODE_VERSION}-darwin-${arch}.tar.gz"
  log "Скачиваю Node ${NODE_VERSION} (${arch}) с nodejs.org"
  curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/${tarball}" -o "/tmp/${tarball}"
  mkdir -p "$HOME/.bookser-node"
  tar -xzf "/tmp/${tarball}" -C "$HOME/.bookser-node" --strip-components=1
  export PATH="$HOME/.bookser-node/bin:$PATH"
}

if ! have_node; then
  log "Node ${NODE_MAJOR}+ не найден, устанавливаю"
  install_node
fi
log "node $(node -v), npm $(npm -v)"

cd "$REPO"

# Firebase iOS config is not in git (public repo): Xcode Cloud secret env IOS_GOOGLE_SERVICE_INFO_PLIST_B64.
if [ -n "${IOS_GOOGLE_SERVICE_INFO_PLIST_B64:-}" ]; then
  printf '%s' "$IOS_GOOGLE_SERVICE_INFO_PLIST_B64" | base64 --decode > ios/App/App/GoogleService-Info.plist
  log "Firebase config: present (from IOS_GOOGLE_SERVICE_INFO_PLIST_B64)"
elif [ ! -f ios/App/App/GoogleService-Info.plist ]; then
  log "ВНИМАНИЕ: нет ios/App/App/GoogleService-Info.plist (секрет IOS_GOOGLE_SERVICE_INFO_PLIST_B64). Вход через Apple и Google в приложении работать не будет (гостевой вход останется). См. docs/appstore/RELEASE-2.1.0.md."
fi

log "npm ci"
npm ci --no-audit --no-fund

# Сборка для App Store: сервер bookser.airl.kz, казахская речь, кнопка Apple (scripts/build-ios.mjs).
log "npm run ios:sync (tsc, vite build, cap sync ios)"
npm run ios:sync

log "Веб-часть собрана, Xcode может собирать оболочку."
