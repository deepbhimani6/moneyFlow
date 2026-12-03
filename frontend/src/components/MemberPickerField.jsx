import React, { useState, useEffect, useMemo } from "react";
import { Autocomplete, TextField, Box, Typography, createFilterOptions } from "@mui/material";
import { memberService } from "../services/api";
import { useProfile } from "../context/ProfileContext";
import { useAuth } from "../context/AuthContext";
import { capitalizeName, isCurrentLoggedInUser } from "../utils/formatters";
import { useRealtimeSync } from "../hooks/useRealtimeSync";

const filter = createFilterOptions();

/**
 * Reusable single-member Autocomplete picker with freeSolo support for Add/Edit modals.
 */
const MemberPickerField = ({
  open,
  resetKey = "",
  disabled = false,
  valueName = "",
  selectedMemberId = null,
  onMemberChange,
  inputRef,
  error = false,
  helperText = "",
  label = "Member Name",
  placeholder = "Search or enter member name...",
  required = true,
}) => {
  const { profile } = useProfile();
  const { user } = useAuth();
  const [members, setMembers] = useState([]);
  const [selectedOption, setSelectedOption] = useState(valueName || null);
  const [inputValue, setInputValue] = useState(valueName || "");
  const hasUserEditedRef = React.useRef(false);

  useEffect(() => {
    if (open) {
      hasUserEditedRef.current = false;
      const cleanName = capitalizeName(valueName || "");
      setSelectedOption(cleanName || null);
      setInputValue(cleanName);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, resetKey]);

  useEffect(() => {
    if (open && !disabled) {
      memberService
        .getMembers()
        .then((res) => {
          if (res.success) {
            setMembers(res.data || []);
          }
        })
        .catch(console.error);
    }
  }, [open, disabled]);

  useRealtimeSync(
    ["members", "users"],
    () => {
      if (open && !disabled) {
        memberService
          .getMembers()
          .then((res) => {
            if (res.success) {
              setMembers(res.data || []);
            }
          })
          .catch(console.error);
      }
    },
    { enabled: Boolean(open && !disabled) }
  );

  const availableMembers = useMemo(() => {
    return members.filter((m) => !isCurrentLoggedInUser(m, profile, user));
  }, [members, profile, user]);

  // Match initial member object once availableMembers finishes loading
  useEffect(() => {
    if (!open || hasUserEditedRef.current || availableMembers.length === 0) return;
    const cleanName = capitalizeName(valueName || "");
    if (selectedMemberId) {
      const matched = availableMembers.find((m) => String(m._id) === String(selectedMemberId));
      if (matched) {
        setSelectedOption(matched);
        setInputValue(capitalizeName(matched.fullName || cleanName));
        return;
      }
    }
    if (cleanName) {
      const matchedByName = availableMembers.find(
        (m) => (m.fullName || "").toLowerCase().trim() === cleanName.toLowerCase()
      );
      if (matchedByName) {
        setSelectedOption(matchedByName);
        setInputValue(capitalizeName(matchedByName.fullName || cleanName));
      }
    }
  }, [open, availableMembers, valueName, selectedMemberId]);

  const commitName = (rawName, memberObj = null) => {
    hasUserEditedRef.current = true;
    const formatted = capitalizeName(rawName || "");
    setSelectedOption(memberObj || formatted || null);
    setInputValue(formatted);
    onMemberChange(formatted, memberObj?._id || null);
  };

  return (
    <Autocomplete
      freeSolo
      clearOnBlur={false}
      selectOnFocus
      disabled={disabled}
      options={availableMembers}
      filterOptions={(options, params) => {
        const filtered = filter(options, params);
        const trimmed = (params.inputValue || "").trim();
        const isExisting = options.some(
          (opt) => (typeof opt === "string" ? opt : opt.fullName || "").toLowerCase() === trimmed.toLowerCase()
        );
        if (trimmed !== "" && !isExisting) {
          filtered.push({
            inputValue: trimmed,
            fullName: `Add "${capitalizeName(trimmed)}"`,
            isNewOption: true,
          });
        }
        return filtered;
      }}
      getOptionLabel={(option) => {
        if (typeof option === "string") return option;
        if (option?.isNewOption) return capitalizeName(option.inputValue || "");
        return capitalizeName(option?.fullName || "");
      }}
      isOptionEqualToValue={(option, val) => {
        if (typeof val === "string") {
          const optName = typeof option === "string" ? option : option?.fullName;
          return (optName || "").toLowerCase() === val.toLowerCase();
        }
        return option?._id === val?._id;
      }}
      value={selectedOption}
      inputValue={inputValue}
      onInputChange={(_, newInputValue, reason) => {
        if (reason !== "reset") {
          hasUserEditedRef.current = true;
          setInputValue(newInputValue);
          onMemberChange(newInputValue, null);
        }
      }}
      onChange={(_, newValue) => {
        if (typeof newValue === "object" && newValue?.isNewOption) {
          commitName(newValue.inputValue, null);
        } else if (typeof newValue === "string") {
          commitName(newValue, null);
        } else if (newValue) {
          commitName(newValue.fullName || "", newValue);
        } else {
          commitName("", null);
        }
      }}
      onBlur={() => {
        if (!disabled && inputValue && inputValue.trim()) {
          const matched = availableMembers.find(
            (m) => (m.fullName || "").toLowerCase().trim() === inputValue.trim().toLowerCase()
          );
          commitName(inputValue.trim(), matched || null);
        }
      }}
      renderOption={(props, option) => {
        if (option.isNewOption) {
          return (
            <Box
              component="li"
              {...props}
              key="add-new-member-option"
              sx={{
                fontWeight: 600,
                color: "primary.main !important",
                display: "flex",
                alignItems: "center",
                gap: 1.5,
                cursor: "pointer",
                bgcolor: "rgba(25, 118, 210, 0.04)",
                "&:hover": { bgcolor: "rgba(25, 118, 210, 0.12)" },
              }}
            >
              <Box
                sx={{
                  width: 22,
                  height: 22,
                  borderRadius: "50%",
                  bgcolor: "primary.main",
                  color: "#ffffff",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 14,
                  fontWeight: 700,
                  flexShrink: 0,
                }}
              >
                +
              </Box>
              <Typography variant="body2" sx={{ fontWeight: 600, color: "primary.main", fontSize: "0.875rem" }}>
                Add &quot;{capitalizeName(option.inputValue)}&quot;
              </Typography>
            </Box>
          );
        }
        return (
          <Box
            component="li"
            {...props}
            key={option._id || option.fullName}
          >
            <Typography variant="body2" sx={{ fontWeight: 500, fontSize: "0.875rem" }}>
              {capitalizeName(option.fullName)}
            </Typography>
          </Box>
        );
      }}
      renderInput={(params) => (
        <TextField
          {...params}
          label={label}
          placeholder={placeholder}
          required={required}
          inputRef={inputRef}
          error={Boolean(error)}
          helperText={helperText}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !disabled && inputValue && inputValue.trim()) {
              const matched = availableMembers.find(
                (m) => (m.fullName || "").toLowerCase().trim() === inputValue.trim().toLowerCase()
              );
              commitName(inputValue.trim(), matched || null);
            }
          }}
          inputProps={{
            ...params.inputProps,
            style: { textTransform: "capitalize" },
          }}
        />
      )}
    />
  );
};

export default MemberPickerField;
