# Sample player turn script for Sidereroll table-cli
# Validate: bun run table validate-script tools/table-cli/examples/sample-turn.dsl --role player
# Run:      bun run table join "<invite>" --character <file> --script tools/table-cli/examples/sample-turn.dsl

dodge self
hold_breath self
roll 1d20+5 "Perception"
log "Holding the line"
end_turn
