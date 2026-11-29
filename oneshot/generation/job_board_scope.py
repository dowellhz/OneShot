"""Allow an editor to clear a missing receipt without exposing another board's tasks."""

from oneshot.canvas.board_store import BOARD_ID, can_edit


def missing_board_jobs(req, inaccessible, jobs, rows):
    bid = req.query.get("board", "")
    if not inaccessible or not BOARD_ID.fullmatch(bid):
        return {}

    from oneshot.canvas.routes import board_meta, board_path

    board = board_meta(board_path(bid))
    if not board or not can_edit(req["user"], board):
        return {}

    recorded = set()
    for node in board.get("nodes", []):
        job = node.get("job") if isinstance(node, dict) else None
        ids = job.get("ids") if isinstance(job, dict) else None
        if isinstance(ids, list):
            recorded.update(jid for jid in ids if isinstance(jid, str))
    missing = {}
    for jid in inaccessible & recorded:
        job = jobs.get(jid)
        row = rows.get(jid)
        owner_board = ((job or {}).get("meta") or {}).get("board") or (row or {}).get("board_id")
        if (job or row) and (not owner_board or owner_board == bid):
            continue
        missing[jid] = {"state": "error", "unavailable": True, "error": "此画布的任务已不可用，请重试"}
    return missing
