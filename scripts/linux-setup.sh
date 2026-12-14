#!/usr/bin/env bash
# Gives your user access to the keyboard devices and uinput (needed by Glyphdrop).
# Note: members of the "input" group can read all keyboard input, so can every program you run.
set -e
echo 'KERNEL=="uinput", GROUP="input", MODE="0660", OPTIONS+="static_node=uinput"' |
  sudo tee /etc/udev/rules.d/99-glyphdrop.rules >/dev/null
echo uinput | sudo tee /etc/modules-load.d/glyphdrop.conf >/dev/null
sudo modprobe uinput
sudo udevadm control --reload-rules
sudo udevadm trigger
if command -v ujust >/dev/null; then
  ujust add-user-to-input-group   # Bazzite and other Universal Blue systems
else
  sudo usermod -aG input "$USER"
fi
echo "Done. Log out and back in."
