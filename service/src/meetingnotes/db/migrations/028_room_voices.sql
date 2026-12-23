-- How many people shared the microphone with the person who recorded, when they said so: 0 is nobody,
-- NULL lets speaker labelling find out.
ALTER TABLE meetings ADD COLUMN room_voices INTEGER CHECK (room_voices BETWEEN 0 AND 30);
