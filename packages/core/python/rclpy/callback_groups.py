"""Callback groups. The browser runs callbacks one at a time whatever the group; groups only decide the deadlock warning."""


class CallbackGroup:
    def __init__(self):
        self.entities = []

    def add_entity(self, entity):
        self.entities.append(entity)

    def has_entity(self, entity):
        return entity in self.entities

    def can_execute(self, entity):
        return True


class MutuallyExclusiveCallbackGroup(CallbackGroup):
    pass


class ReentrantCallbackGroup(CallbackGroup):
    pass
