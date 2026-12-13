# Sourced by both deployment paths. Keep this file in the server archive.
# Only ever write optional secrets on the VPS. Empty inputs keep the installed values.
install_bookser_keys() {
  local env_file=$1 name value tmp names=""
  local -a assignments=()
  for name in TELEGRAM_BOT_TOKEN GEMINI_API_KEY REVENUECAT_SECRET_API_KEY REVENUECAT_WEBHOOK_AUTH; do
    value="${!name:-}"
    [ -n "$value" ] || continue
    if [[ "$name" == REVENUECAT_* ]]; then
      # Clipboard copies of openssl output commonly include its terminal LF.
      # Trim only the outside. A space within e.g. "Bearer token" is significant.
      value="${value#"${value%%[![:space:]]*}"}"
      value="${value%"${value##*[![:space:]]}"}"
    fi
    if [[ -z "$value" || "$value" == *$'\r'* || "$value" == *$'\n'* || "$value" == *"'"* ]]; then
      echo "Invalid format for $name" >&2
      return 1
    fi
    assignments+=("$name='$value'")
    names="$names $name"
  done
  touch "$env_file" && chmod 600 "$env_file" && chown root:root "$env_file" || return 1
  [ -n "$names" ] || return 0
  # Validate all inputs first, then rotate both RevenueCat values in one rename.
  tmp=$(mktemp "$env_file.XXXXXX") || return 1
  awk -v names="$names" 'BEGIN { n=split(names, keys, " "); for(i=1;i<=n;i++) drop[keys[i]]=1 }
    { key=$0; sub(/=.*/, "", key); if (!(key in drop)) print }' "$env_file" > "$tmp" &&
    printf '%s\n' "${assignments[@]}" >> "$tmp" &&
    mv "$tmp" "$env_file" || { rm -f "$tmp"; return 1; }
  for name in $names; do echo "Set $name"; done
}

# Earlier installs have only /assets/. A longer prefix keeps CORS scoped to speech
# models without changing cache headers or adding a second origin to the API.
bookser_model_location() {
  local site=$1
  if grep -Eq '^[[:space:]]*location[[:space:]]+(\^~[[:space:]]+)?/assets/speech/[[:space:]]*\{' "$site"; then
    awk '
      /^[[:space:]]*location[[:space:]]+(\^~[[:space:]]+)?\/assets\/speech\/[[:space:]]*\{/ { inModels=1 }
      inModels && /^[[:space:]]*add_header[[:space:]]+Access-Control-Allow-Origin[[:space:]]/ {next}
      { print }
      inModels == 1 { print "        add_header Access-Control-Allow-Origin \"capacitor://localhost\";"; inModels=2 }
      inModels && /}/ { inModels=0 }
    ' "$site"
  else
    awk '
      !done && /^[[:space:]]*location[[:space:]]+(\^~[[:space:]]+)?\/assets\/[[:space:]]*\{/ {
        print "    location ^~ /assets/speech/ {"
        print "        add_header Access-Control-Allow-Origin \"capacitor://localhost\";"
        print "        expires 1y;"
        print "        add_header Cache-Control \"public, immutable\";"
        print "        include snippets/bookser-security-headers.conf;"
        print "        try_files $uri =404;"
        print "    }"
        done=1
      }
      {print}
      END { if (!done) exit 1 }
    ' "$site"
  fi
}

configure_bookser_models() {
  local site="" path tmp backup
  for path in /etc/nginx/sites-enabled/* /etc/nginx/conf.d/*.conf; do
    [ -f "$path" ] || continue
    grep -Eq '^[[:space:]]*server_name[[:space:]]+bookser\.airl\.kz[;[:space:]]' "$path" || continue
    grep -Eq '^[[:space:]]*location[[:space:]]+(\^~[[:space:]]+)?/assets/' "$path" || continue
    site=$(readlink -f "$path")
    break
  done
  if [ -z "$site" ]; then echo "Bookser assets location missing" >&2; return 1; fi
  tmp=$(mktemp) || return 1
  if ! bookser_model_location "$site" > "$tmp"; then rm -f "$tmp"; return 1; fi
  if cmp -s "$site" "$tmp"; then rm -f "$tmp"; return 0; fi
  # Backups outside sites-enabled, whose wildcard can also load .backup files.
  mkdir -p /var/backups
  backup="/var/backups/bookser-models-$STAMP.conf"
  cp -a "$site" "$backup" || { rm -f "$tmp"; return 1; }
  cat "$tmp" > "$site" || { cp -a "$backup" "$site"; rm -f "$tmp"; return 1; }
  rm -f "$tmp"
  if nginx -t && systemctl reload nginx; then
    echo "Bookser speech models enabled for iPhone"
  else
    cp -a "$backup" "$site"
    echo "Nginx rejected the speech location, restored previous config" >&2
    return 1
  fi
}
