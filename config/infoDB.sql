SELECT `ndx`, `name`, `score`, `completed`, `created`
FROM `rg_tw_hallOfFame`
ORDER BY `ndx` DESC
LIMIT :limit
