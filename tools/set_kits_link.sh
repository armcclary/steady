#!/bin/sh
# Usage: tools/set_kits_link.sh https://buy.stripe.com/xxxx
set -e
case "$1" in https://buy.stripe.com/*) ;; *) echo "Need a https://buy.stripe.com/ link"; exit 1;; esac
sed -i "s#KITS_STRIPE_LINK#$1#" public/support.html
grep -q KITS_STRIPE_LINK public/*.html && { echo "placeholder still present"; exit 1; } || echo "Kits link set."
