export function renderTaskList(cards, tasks, createCard) {
  return tasks.map(task => {
    let card = cards.get(task.id);
    if (!card) {
      card = createCard(task);
      cards.set(task.id, card);
    }
    card.update(task);
    return card.node;
  });
}
