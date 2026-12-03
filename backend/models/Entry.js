const mongoose = require("mongoose");
const { capitalizeName } = require("../utils/formatters");

const entrySchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Member",
      index: true,
      default: null,
    },
    entryCreator: {
      type: String,
      trim: true,
      default: "",
    },
    receiver: {
      type: String,
      trim: true,
      default: "",
    },
    fromReceive: {
      type: String,
      trim: true,
      default: "",
    },
    memberId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Member",
      default: null,
    },
    type: {
      type: String,
      enum: ["Add Balance", "Expense", "Loan", "Received", "Split", "Installment"],
      required: [true, "Type is required"],
      default: "Expense",
    },
    paymentStatus: {
      type: String,
      enum: ["Received", "Pending"],
      default: "Pending",
    },
    status: {
      type: String,
      default: function () {
        return this.type || "Expense";
      },
    },
    amount: {
      type: Number,
      required: [true, "Amount is required"],
      min: [0, "Amount cannot be negative"],
    },
    date: {
      type: String,
      required: true, // Format: YYYY-MM-DD
    },
    time: {
      type: String,
      required: true, // Format: HH:mm (or HH:mm:ss)
    },
    // Split metadata
    isSplit: {
      type: Boolean,
      default: false,
    },
    splitGroupId: {
      type: String,
      default: null,
    },
    originalTotalAmount: {
      type: Number,
      default: null,
    },
    isMine: {
      type: Boolean,
      default: false,
    },
    creatorUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Member",
      index: true,
      default: null,
    },
    description: {
      type: String,
      trim: true,
      default: "",
    },
    isAutoSettled: {
      type: Boolean,
      default: false,
    },
    settlementGroupId: {
      type: String,
      default: null,
      index: true,
    },
  },
  { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } },
);

entrySchema
  .virtual("EntryCreator")
  .get(function () {
    return this.entryCreator;
  })
  .set(function (v) {
    this.entryCreator = v;
  });

entrySchema
  .virtual("fromName")
  .get(function () {
    return this.fromReceive;
  })
  .set(function (v) {
    if (!this.fromReceive) this.fromReceive = v;
  });

entrySchema
  .virtual("forName")
  .get(function () {
    return this.receiver || this.entryCreator;
  })
  .set(function (v) {
    if (!this.receiver) this.receiver = v;
  });

entrySchema
  .virtual("forFromName")
  .get(function () {
    return this.fromReceive || this.entryCreator;
  })
  .set(function (v) {
    if (!this.fromReceive) this.fromReceive = v;
  });

entrySchema.pre("validate", function () {
  if (!this.receiver && this.entryCreator) {
    this.receiver = this.entryCreator;
  }
  if (!this.entryCreator && this.receiver) {
    this.entryCreator = this.receiver;
  }
  if (this.type === "Installment") {
    this.paymentStatus = "Received";
    this.status = "Installment";
  }
});

entrySchema.pre("save", function () {
  if (this.isModified("entryCreator") && this.entryCreator) {
    this.entryCreator = capitalizeName(this.entryCreator);
  }
  if (this.isModified("receiver") && this.receiver) {
    this.receiver = capitalizeName(this.receiver);
  }
  if (this.isModified("fromReceive") && this.fromReceive) {
    this.fromReceive = capitalizeName(this.fromReceive);
  }
});

module.exports = mongoose.model("Entry", entrySchema, "to-receive");
