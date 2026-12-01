from typing import Literal

from pydantic import BaseModel, Field, model_validator

Difficulty = Literal["green", "blue", "black"]
Enjoy = Literal["love", "like", "meh"]
Terrain = Literal["groomers", "moguls", "trees", "steeps", "park"]


class Endpoint(BaseModel):
    """Either a raw coordinate or a named feature (lift or trail)."""
    coordinate: tuple[float, float] | None = Field(None, description="[longitude, latitude]")
    feature_id: str | None = None
    # Which end of a feature: a trail's top or bottom, a lift's bottom (board)
    # or top (arrive). Default: start at a trail's top or a lift's bottom; end at
    # a trail's bottom or a lift's top.
    end: Literal["top", "bottom"] | None = None

    @model_validator(mode="after")
    def exactly_one(self):
        if (self.coordinate is None) == (self.feature_id is None):
            raise ValueError("Give exactly one of coordinate or feature_id")
        return self


class PreferencesIn(BaseModel):
    """Soft preferences from the profile and today's session (see routing/preferences.py)."""
    enjoy: dict[Difficulty, Enjoy] = {}
    challenge: int = Field(3, ge=1, le=5)
    fall_concern: Literal["low", "medium", "high"] = "medium"
    flats_bother: Literal["no", "a_bit", "yes"] = "no"
    likes: list[Terrain] = []
    avoids: list[Terrain] = []
    energy: Literal["fresh", "ok", "tired"] = "ok"


class RouteRequest(BaseModel):
    start: Endpoint
    destination: Endpoint
    allow: list[Difficulty] = ["green", "blue", "black"]
    include_unknown: bool = False
    # "nearest_allowed" is for pins dropped by hand: the pin moves to the nearest
    # run the skier allows, up to 200 m. "strict" keeps the original 20 m rule.
    snap: Literal["strict", "nearest_allowed"] = "strict"
    max_snap_m: float = Field(10, ge=0, le=200)
    preferences: PreferencesIn | None = None


class RecommendRequest(BaseModel):
    allow: list[Difficulty] = ["green", "blue", "black"]
    preferences: PreferencesIn = PreferencesIn()
    area: str | None = None
    terrain: Terrain | None = None
    limit: int = Field(20, ge=1, le=100)
